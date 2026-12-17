# BehavioGuard

A cybersecurity and machine learning lab for studying keystroke and mouse dynamics alongside password authentication. It runs locally with SQLite or on Vercel with PostgreSQL. A fresh copy starts with **no participants, training data, trained models or evaluation results**.

## Identify a tester in the browser

Open **Try demo** or go to `/practice`. On an unconfigured Vercel deployment this is also the home page. Use one browser profile, one site address, a physical keyboard and a mouse or trackpad.

1. Choose **Enrol**. With the tester’s permission, enter a unique nickname and tick the consent box. Type the sentence naturally, then click all seven targets. Choose **Next sample** and repeat until three samples are saved.
2. Choose **Enrol another person**. Have a second participant complete three rounds under a different nickname. You can add up to 24 people and 15 samples per person. A repeated name, ignoring case and extra spaces, continues that profile.
3. Choose **Identify**. Leave the name blank for a blind test or enter a name to check the result afterwards. Agree to the comparison and take one fresh test. Only profiles with at least three samples compete.
4. Read **Likely match** or **Uncertain**. Repeat with other consenting people. To measure performance, record the actual tester independently for each new trial, count correct, incorrect and uncertain results separately, and report all three counts with the total. Include trials with people who never enrolled. Don’t use the enrolment rounds as test results.
5. Under **Saved profiles**, use the bin icon for one profile or **Clear all** on a shared computer. Clear **History** separately for anonymous practice results.

### How the browser identifies a tester

A nearest-neighbour classifier compares ten numerical summaries. It uses median key hold time, hold variation, median flight time, median key press interval, interval variation, median click duration, click variation, median time between clicks, path efficiency and average distance from the target centre. Variation is the median absolute deviation. The code in `static/identifier.js` rescales features, then ranks each ready profile by the average distance to its two nearest examples. It rejects a distant winner using the profile’s typical leave-one-out distance with bounds. It also rejects close ties. These thresholds are classroom heuristics. There is no calibrated probability or guaranteed recognition of strangers.

The classifier sees only numeric groups. The optional answer is compared after prediction. Identification trials never become training samples. Names and enrolment summaries persist in **local storage on this browser and origin** until cleared. Anyone with access to this browser profile could read or change them. Use nicknames. The demo sends no names or samples to Flask. Clearing browser data removes profiles, and private windows may discard them on exit.

Identification is an experiment. It cannot authenticate an account. The separate account system below uses server-side Random Forest and SVM verification, its own consent and its own training data. Browser profiles cannot be imported as verified accounts. To run the browser model’s unit tests with Node.js 20 or newer, use `node --test tests/identifier.test.js`. Test fixtures serve only to check the code and are excluded from deployments.

## Publish to GitHub and Vercel

Start with [DEPLOY.md](DEPLOY.md). On Windows, run **Publish-Windows.cmd** from a clean extraction to create a private GitHub repository and open Vercel. A hosted deployment starts in demo mode until you configure its database and private settings. Use separate data and credentials for local and hosted installations. Only the downloaded source archive needs the publishing helper.

## Local setup on Windows

1. Install 64-bit **Python 3.12** with the Python launcher. Use a physical keyboard and a mouse or trackpad.
2. Extract the entire ZIP to a writable folder. Open the extracted BehavioGuard folder.
3. Double-click **Start-Windows.cmd**. It creates a private Python environment and downloads the listed Python packages on first use.
4. At the first prompt choose an administrator username, then type a unique passphrase of 12–128 characters twice. Password entry is hidden. Keep the passphrase somewhere safe.
5. Keep the terminal open. The browser opens [the local app](http://127.0.0.1:5000/). If it does not, open that link on the same computer.
6. Click **Create account** for each participant. The administrator account is separate. You can also choose **Try demo** without signing in.
7. Stop the server with Ctrl+C. To return, double-click the launcher again. Data persists in the local instance folder.

If Windows hides extensions, the launcher may appear as **Start-Windows**. Do not run it inside the ZIP. No administrator privileges, cloud account, API keys or separate database installation are needed.

## Manual installation

Run these commands in the extracted folder. Python 3.12 is recommended. An internet connection is needed to install packages. The application itself uses local assets and can run offline.

**Windows, Command Prompt or PowerShell**

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe start.py
```

**macOS or Linux**

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python start.py
```

If the Python launcher is unavailable, substitute the full path to your Python 3.12 executable. On Linux the distribution's Python venv package may be needed. The rest of this guide uses `python` to mean the interpreter in your virtual environment.

## Run a class demonstration

| Stage | Behaviour |
| --- | --- |
| Demo | Enrol and Identify use profiles saved in this browser. Anonymous Practice keeps up to 20 results in this tab until you clear History or close the tab. No account access is granted. |
| Untrained | A participant signs in with a password. After consent, the server saves paired feature summaries for enrolment. Password-only status remains visible. |
| Trained | A protected participant must pass both a password check and a fresh behaviour test. A pending session cannot view the dashboard or add enrolment samples. |
| Paused | Missing model data or an integrity failure blocks verification. An operator must restore verification or perform supervised recovery. |

### Collect paired samples for account verification

Use **at least two different consenting people**, each with a separate participant account. Keep the browser zoom, input device and screen size consistent. Use the same application and database, preferably on one computer for consistent hardware. Participants can take turns. Do not share passwords.

1. Register a participant, choose **Start enrolment**, read the privacy information and give consent.
2. Type the fixed sentence naturally. The next key is highlighted. Use Backspace to correct mistakes. Click **Continue to mouse** and click the seven targets in order.
3. Choose **Next sample** until three paired tests are saved. Choose **Finish session** and sign out. Registration counts as the first sign-in.
4. Sign in again and repeat until that participant has three complete sessions. Repeat for a second participant. Aim to space sessions across different days.
5. The classroom minimum is 9 paired samples per person, 18 total. Each sign-in has a separate session ID. Signing out before three samples leaves a partial session that is excluded from training. More complete sessions can be collected before activation.

### Train, evaluate and demonstrate a login

1. Sign in as the local administrator on the same computer. The admin dashboard shows who is ready.
2. Select **Train & activate** for the participant you want to verify. Confirm. This trains both models, evaluates them on reserved sessions and invalidates existing sign-ins for that participant. Repeat for other participants if desired.
3. Review the sample counts, the three confusion matrices and the FAR and FRR. Record the size of the test set when presenting results. Repeated training with the same samples supplies no new evidence.
4. Sign out of the admin account. Sign in as the protected participant. A password alone now opens the identity check. Complete a fresh test. A low-risk decision opens the dashboard. Other decisions generate an in-app alert and restrict access. The outcome depends on the participant's actual sample.
5. For a supervised comparison, the account owner can enter their own password and invite a consenting second person to perform just the challenge. Use a dedicated classroom account without private material. A second person may pass if the model makes a false acceptance. A real owner can also be rejected.
6. Use the bell or **Activity** to view alerts. User and administrator review markers are separate. Notifications appear in the app when pages load. There is no email or SMS service.

## What the ML pipeline measures

The fixed sentence and target task create a paired observation from the **same** participant. No outside datasets are joined. During account enrolment or verification, the browser sends 17 numerical summaries to the server after both tasks. Demo results never enter the database. A verification attempt records its decision and model outputs, without adding a training row.

| Feature group | Meaning |
| --- | --- |
| hold_ms, hold_sd | Mean and standard deviation of key-down to key-up durations |
| flight_ms, flight_sd | Gap between a key release and the next key press. Overlaps can be negative. |
| interval_ms, interval_sd | Time between successive key presses |
| typing_ms, corrections | Total typing duration and Backspace count |
| speed, acceleration | Mean path speed in CSS pixels per second and mean absolute change of speed per second |
| efficiency | Sum of straight target-to-target distances divided by travelled distance |
| click_ms, click_sd | Mouse-button hold summary |
| between_ms, between_sd | Time between target presses |
| offset_px, mouse_ms | Mean distance from target centres and total movement-task time |

The live display also shows words per minute, estimated at five characters per word, and the share of correct printable keystrokes. These two display metrics are not extra model inputs.

### Model design and evaluation

- The selected participant is the positive class. All other eligible participants supply comparison samples. Each account has an independent binary verifier.
- For every participant, the last complete session by collection order is held out. Earlier complete sessions form the training split. Today's deployment uses exactly the fitted models that produced the evaluation. Partial sessions, user IDs, timestamps, login outcomes and administrator data are excluded.
- Random Forest uses 160 trees with balanced class weights. The SVM pipeline fits StandardScaler on the training split only, followed by an RBF SVC with balanced class weights. See learning.py for the exact configuration.
- The fixed classroom decision requires a Random Forest positive score of at least 0.60 **and** an SVM decision margin of at least zero. Both passing gives low risk and access. A disagreement gives elevated risk. Two declines give high risk. Both elevated and high risk deny access and create alerts. The thresholds have not been calibrated with a human study. Neither output gives the probability that someone is an attacker.
- Accuracy is (TP + TN) / N. Precision is TP / (TP + FP), shown as undefined when there are no positive predictions. Recall is TP / (TP + FN). F1 is 2TP / (2TP + FP + FN). False acceptance rate is FP / (FP + TN). False rejection rate is FN / (FN + TP). TP counts genuine samples accepted, TN counts comparisons declined, FP counts comparisons accepted and FN counts genuine samples declined.
- The minimum yields only three genuine and three comparison tests per verifier. That is enough for demonstrating the workflow. For a stronger study, recruit more consenting people, collect more independent sessions, and reserve new people for an additional evaluation. Current comparisons reuse identities across sessions, so the metrics cannot establish performance against unseen people. Avoid tuning on the reported test data.

## Data and privacy

Collection runs only inside the typing field and the pointer task. There is no system-wide monitoring. The typing challenge has no password field. Raw keys, typed challenge content and pointer paths stay in memory on the page. Password fields are used only for account management and authentication. Stored passwords are salted scrypt hashes.

**My data** exports the signed-in participant's numerical features as CSV. Treat behavioural features and exported files as sensitive. **Withdraw and delete profile** requires the current password and confirmation. It removes that person's samples, consent, stored model scores and all models built using those samples. It signs the participant out and returns that account to password-only enrolment. Other affected accounts remain paused until retrained or reset. Event descriptions and dates remain. Delete exported copies separately.

For local use, the SQLite database and the generated session/model key live under `instance/`. Keep this folder private, outside version control and outside synced public folders. SQLite data is not encrypted by the application. Use a supervised computer and appropriate operating system permissions. Stop the app before backing up the folder. A backup must include the matching key. Do not import unknown database files or model artifacts.

## Local operator commands

With the virtual environment active, run from the project folder.

```bash
python -m flask --app app create-admin operator
python -m flask --app app reset-profile participantName
python -m unittest discover -s tests -v
```

The first command adds another password-only administrator with a hidden password prompt. Use it only when you need an extra operator. Public registration never grants this role. The second is a **recovery operation**. Check the person's identity in person first. It revokes active sign-ins, removes their verifier, clears their account throttle and preserves consented enrolment samples. They can then collect more samples and the administrator can retrain. Use the participant's actual username. No recovery backdoor or default password is included.

The optional PostgreSQL integration test uses the pgserver package on Linux. The test command uses synthetic fixtures in temporary, isolated databases. They test code behaviour only. No test database, prediction, model or accuracy claim is shipped as a participant result.

## Boundaries and troubleshooting

- This is a supervised classroom prototype. Keep the desktop development server on 127.0.0.1 only. For a hosted course demonstration use the separate Vercel configuration described in DEPLOY.md. Do not use this experimental verifier to protect important accounts.
- The server validates summary shape and range, checks a one-time challenge and binds it to the signed-in session. Browser input is untrusted. A modified client can submit invented feature values. The design has no hardware attestation or proof of liveness. An operator must supervise registration and enrolment to ensure account labels are genuine.
- Server-side sessions expire after one hour or after ten minutes for a pending verification. A test challenge lasts five minutes. Restart after a timeout, missed key release or incomplete pointer measurement. Only the latest open task in the same session can submit.
- Three failed behavioural checks end the pending session. Seven recent failed password or behaviour checks for one username pause further password attempts for ten minutes. A separate local address limit applies. Use a fresh sign-in after waiting.
- If installation fails, check the Python version, internet access and whether the extracted folder is writable. If port 5000 is busy, stop the other local server. For another port, after creating an admin, run `python -m flask --app app run --host 127.0.0.1 --port 5050`.
- If a model is unavailable after a package change, restore the matching key and dependency versions or use the administrator's retrain function. The application checks version and HMAC before reading its local model artifacts.

## Project map

| Path | Purpose |
| --- | --- |
| app.py and schema.sql | Flask routes, authentication, sessions, role checks, SQLite and alerts |
| learning.py | Feature validation, splits, model training, signing and evaluation |
| static/identifier.js and static/people.js | Browser-only identification, profile management and consent |
| static/lab.js | Scoped timing collection, pointer task and practice history |
| templates/ and static/ | Dashboards, forms, diagrams, CSS and local assets |
| tests/test_app.py | Isolated integration and metric tests |
| Start-Windows.cmd and start.py | Windows setup, first-run administrator and local launcher |

The included DM Sans and DM Mono fonts use their accompanying SIL Open Font Licences. Lucide icons have their licence in static/ICON-LICENSE.txt.
