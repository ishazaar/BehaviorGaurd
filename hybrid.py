"""Small feature-token Transformer-CNN, implemented in NumPy for CPU deployment.

No external weights. Rows for one trial are ordered numerical features, not a
reconstructed time series. The browser model uses the same operations with 10
features and one class per ready profile. Here there are 17 features and two
classes: comparison and genuine. Training never sees the held-out sessions.
"""
import numpy as np

D, H = 6, 8


def _softmax(scores):
    values = np.exp(scores - scores.max(axis=-1, keepdims=True))
    return values / values.sum(axis=-1, keepdims=True)


def initialise(length):
    rng = np.random.default_rng(9327)

    def matrix(m, n):
        radius = np.sqrt(6 / (m+n))
        return rng.uniform(-radius, radius, (m, n))

    return [matrix(D, D), matrix(D, D), matrix(D, D), matrix(D, H),
            matrix(H, D), matrix(3*D, H), matrix(((length+1)//2)*H, 2), np.zeros(2)]


def network(p, z, targets=None, weights=None):
    """Forward pass. When labels are supplied, also return cross-entropy gradients."""
    batch, length = z.shape
    index = np.broadcast_to(np.arange(length), z.shape)
    x = np.stack([z, -z, np.sin(index), np.cos(index), index/length, np.ones_like(z)], axis=2)
    q, k, v = [x @ w for w in p[:3]]
    att = _softmax((q @ k.transpose(0, 2, 1)) / np.sqrt(D))
    ctx = x + att @ v
    ff = np.tanh(ctx @ p[3])
    residual = ctx + ff @ p[4]
    inv = 1 / np.sqrt(residual.var(axis=-1, keepdims=True) + 1e-5)
    norm = (residual - residual.mean(axis=-1, keepdims=True)) * inv
    padded = np.pad(norm, ((0, 0), (1, 1), (0, 0)))
    windows = np.concatenate([padded[:, i:i+length] for i in range(3)], axis=2)
    conv = np.tanh(windows @ p[5])
    # Pairwise average pooling. Repeat an unpaired final position.
    pairs = conv if length % 2 == 0 else np.concatenate([conv, conv[:, -1:]], axis=1)
    pooled = pairs.reshape(batch, -1, 2, H).mean(axis=2).reshape(batch, -1)
    probs = _softmax(pooled @ p[6] + p[7])
    if targets is None:
        return probs

    def product(a, b):
        return a.reshape(-1, a.shape[-1]).T @ b.reshape(-1, b.shape[-1])

    dy = probs.copy()
    dy[np.arange(batch), targets] -= 1
    dy *= weights[:, None]
    dp = (dy @ p[6].T).reshape(batch, -1, H)
    dc = np.repeat(dp / 2, 2, axis=1)[:, :length]
    if length % 2:
        dc[:, -1] *= 2
    dc *= 1 - conv**2
    dw = dc @ p[5].T
    dn = np.zeros_like(padded)
    for i in range(3):
        dn[:, i:i+length] += dw[:, :, i*D:(i+1)*D]
    dn = dn[:, 1:-1]
    dr = inv * (dn - dn.mean(axis=2, keepdims=True) - norm*(norm*dn).mean(axis=2, keepdims=True))
    df = (dr @ p[4].T) * (1 - ff**2)
    du = dr + df @ p[3].T
    da = du @ v.transpose(0, 2, 1)
    ds = att * (da - (da * att).sum(axis=2, keepdims=True)) / np.sqrt(D)
    return [product(x, ds @ k), product(x, ds.transpose(0, 2, 1) @ q),
            product(x, att.transpose(0, 2, 1) @ du), product(ctx, df),
            product(ff, dr), product(windows, dc), pooled.T @ dy, dy.sum(axis=0)]


def fit(features, targets):
    raw = np.asarray(features, dtype=float)
    centre = raw.mean(axis=0)
    # Floors keep near-constant training features from dominating distance checks.
    floors = np.array([8, 6, 25, 25, 25, 20, 750, 1, 75, 1000, .045, 12, 10, 60, 40, 2, 350])
    scale = np.maximum(raw.std(axis=0), floors)
    z = (raw-centre)/scale
    positive = z[targets == 1]
    typical = np.median(positive, axis=0)
    spread = np.sqrt(((positive-typical)**2).mean(axis=1))
    radius = np.clip(2.25*np.median(spread), .85, 1.8)
    p = initialise(z.shape[1])
    m = [np.zeros_like(w) for w in p]
    v = [np.zeros_like(w) for w in p]
    weights = .5/np.bincount(targets)[targets]
    z = z.clip(-4, 4)
    for step in range(1, 56):
        gradients = network(p, z, targets, weights)
        for i, g in enumerate(gradients):
            g += .0005*p[i]
            m[i] = .9*m[i] + .1*g
            v[i] = .999*v[i] + .001*g*g
            p[i] -= .015 * (m[i]/(1-.9**step)) / (np.sqrt(v[i]/(1-.999**step))+1e-8)
    return dict(weights=p, centre=centre, scale=scale, typical=typical, radius=float(radius))


def score(model, features):
    z = (np.asarray(features) - model["centre"])/model["scale"]
    distance = np.sqrt(((z-model["typical"])**2).mean(axis=1))
    genuine = network(model["weights"], z.clip(-4, 4))[:, 1]
    if not (np.isfinite(genuine).all() and np.isfinite(distance).all()):
        raise ValueError("Non-finite output")
    return genuine, distance <= model["radius"]
