"""Regression tests use generated arrays only for numerical checks, never as course data."""
import unittest
import numpy as np
import hybrid


class GradientTests(unittest.TestCase):
    def test_network_gradients_against_finite_differences(self):
        rng = np.random.default_rng(44)
        x = rng.normal(size=(3,17))
        y = np.array([0,1,1])
        weights = np.array([.5,.25,.25])
        params = hybrid.initialise(17)
        grad = hybrid.network(params,x,y,weights)

        def loss():
            pred = hybrid.network(params,x)
            return -np.dot(weights, np.log(pred[np.arange(len(x)),y]))

        eps = 1e-5
        for i, (matrix, expected) in enumerate(zip(params,grad)):
            for j in [0, matrix.size//2, matrix.size-1]:
                previous = matrix.flat[j]
                matrix.flat[j] = previous + eps
                hi = loss()
                matrix.flat[j] = previous - eps
                lo = loss()
                matrix.flat[j] = previous
                self.assertAlmostEqual((hi-lo)/(2*eps), expected.flat[j], places=7, msg=f"layer {i}")

    def test_training_updates_attention_convolution_and_classifier(self):
        x = np.random.default_rng(6).normal(size=(12,17))*20
        y = np.arange(12)%2
        params = hybrid.fit(x,y)
        for before, after in zip(hybrid.initialise(17), params["weights"]):
            self.assertGreater(np.linalg.norm(before-after),1e-5)
        score, familiar = hybrid.score(params,x+1e6)
        self.assertTrue(np.all(np.isfinite(score)))
        self.assertFalse(familiar.any())
