# TimeCapsule React Native + FastAPI

TimeCapsule is a mobile app for recording three-second personal and group vlogs,
creating demo profiles, and managing calendar events. The phone runs the app;
your computer runs the API that processes videos and saves shared data.

## What the project uses

| Technology | What it does |
| --- | --- |
| **TypeScript** | The language used to write the mobile app. |
| **React Native + Expo** | Build and run the app on phones. This project uses Expo SDK 57. |
| **Expo Router** | Moves between screens such as Home, Camera, and Calendar. |
| **Python** | The language used to write the backend. |
| **FastAPI + Uvicorn** | FastAPI handles requests from the phone; Uvicorn runs the API server. |
| **SQLite** | Saves profiles, groups, and vlog records in a database on the computer. Included with Python. |
| **FFmpeg + FFprobe** | Process video orientation and check video/audio information. |
| **AsyncStorage** | Remembers the active profile and saves calendar events locally on each phone. |

The app code is in `src/`. The Python API is in `backend/`.

## 1. Set up the computer once

These instructions are for **macOS**. One Mac can host the demo for several phones.
People only trying the app on their phones do not need Node, Python, or project packages.

Install these tools on the Mac:

- [Node.js 24 LTS](https://nodejs.org/en/download) — includes `npm` and `npx`, used to install and run the app.
- [Python 3.12 or newer](https://www.python.org/downloads/) — runs the API.
- [Homebrew](https://brew.sh/) — follow its installation instructions; used below to install FFmpeg.

Download this repository from GitHub using **Code → Download ZIP** and unzip it,
or use your existing cloned copy. Find the project folder containing `package.json`
and `backend/`. You can use any text editor; VS Code is optional.

Open the Mac's **Terminal** app from **Applications → Utilities**. Type `cd `
(including the space), drag the project folder from Finder into the terminal,
then press **Return**. This tells the terminal which folder to work in.

Run these commands one line at a time, waiting for each to finish:

```sh
brew install ffmpeg
npm ci
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
```

These install the video tools, app packages, and Python API packages. The `.venv`
folder keeps this project's Python packages together. You do not need to activate
it: the commands below use its Python directly. If you just installed the tools
and a command is not found, close and reopen the terminal, then enter the project
folder again before trying again.

Run all commands below from this same project folder.

## 2. Start the API — terminal 1

```sh
backend/.venv/bin/python -m uvicorn main:app --app-dir backend --host 0.0.0.0 --port 8000
```

Wait for `Uvicorn running on http://0.0.0.0:8000`.
**Leave this terminal running.** It is normal that it no longer shows a place to
enter another command. Use a second terminal for the next steps.

To check the API on the Mac, open this address in a browser:

```text
http://localhost:8000/health
```

You should see `{"status":"ok"}`. The API also has an interactive page at
`http://localhost:8000/docs` where you can see its available requests.

## 3. Set the phone's API address — terminal 2

Connect the Mac and phones to the **same Wi-Fi**. Open a second Terminal window
with **Command+N** and enter the project folder using the same `cd ` and drag
method from step 1. Find the Mac's Wi-Fi IP address:

```sh
ipconfig getifaddr en0
```

The result looks like `192.168.1.100`. If nothing appears, find the IP in
**System Settings → Wi-Fi → Details → TCP/IP**.

On first setup, create `.env.local` using this command. Skip the copy if that
file already exists:

```sh
cp .env.example .env.local
```

Open `.env.local` in your text editor. Replace the example IP with the Mac's
actual IP, keep port `8000`, and save it as plain text:

```env
EXPO_PUBLIC_API_URL=http://192.168.1.100:8000
```

The IP above is only an example. Phones must use the Mac's Wi-Fi IP, rather than
`localhost` or `0.0.0.0`. If the IP changes, update this file and restart Expo.

## 4. Start Expo — terminal 2

Create a free [Expo account](https://expo.dev/signup) if needed, then sign in:

```sh
npx expo login
```

Follow the login prompts. You usually only need to log in once. Then run:

```sh
npx expo start --lan
```

Wait for the **QR code** and leave this terminal running too. The API terminal
and Expo terminal must both stay running while people explore the demo.

## 5. Open the app on a phone

1. Install **Expo Go** from the App Store or Google Play. Use a version compatible with Expo SDK 57.
2. Connect the phone to the same Wi-Fi as the Mac.
3. On a physical iPhone, sign in to Expo Go with the **same Expo account** used by `npx expo login` on the Mac. This is an [Expo requirement](https://docs.expo.dev/troubleshooting/expo-go-sign-in-required/).
4. In the phone's browser, open `http://192.168.1.100:8000/health`, replacing the example IP with the Mac's IP. Confirm it shows `{"status":"ok"}`.
5. On iPhone, scan the terminal QR code using the **Camera** app and tap the Expo Go link. On Android, use Expo Go's **Scan QR code** option.
6. Allow Camera, Microphone, and Local Network access when prompted.

If the health page cannot connect, check that terminal 1 is still running,
the IP is correct, and the Mac firewall allows incoming Python connections.
Guest Wi-Fi can block connections between devices. If only the app cannot connect,
check Expo Go's Local Network permission in the phone's settings.

## 6. Create a TimeCapsule demo account

The Expo account above opens the development app. A **TimeCapsule demo account**
is a separate profile created inside the app:

1. Tap **Create Account** and enter an email in a valid format, such as `alex@example.com`. Use a different email for each participant.
2. Enter the demo verification code **123456**. No email is sent.
3. Enter a throwaway password of at least **8 characters**, such as `demo1234`.
4. Enter your display name and birthday, optionally choose a photo, and finish signup.

For now, these are demo profiles, **not real authenticated accounts**. Passwords
are not stored or checked when logging in. Later, choose **Log In** and enter the
same email to resume that profile, including from another phone connected to the
same backend. Remember the email you used. Real authentication will come later;
use this demo only on a trusted local network.

To try groups with two phones, scan the same Expo QR code on both and create
different TimeCapsule profiles. On one phone, tap **+ → Create a group** on Home.
Open the group, tap its name, and copy the **#** code. On the other phone, tap
**+ → Join with code** and enter it. Record from the group's camera button, wait
for processing, and tap **Add** to save to your personal vlog and the selected
group. Only one vlog can be saved per user per recording hour.

## Next time you run the app

Repeat **step 2** to start the API and **step 4's `npx expo start --lan`** command
in a second terminal, then scan the QR code. You do not need to reinstall packages
or create another demo profile each time. Check step 3 if the Mac's IP changes.
Keep the Mac awake during the demo.

To stop, press **Ctrl+C** in each server terminal. Stopping the servers does not
erase saved data:

- Profiles, groups, and vlog records are in `backend/data/demo.sqlite3`.
- Saved videos and profile images are in `backend/data/media/`.
- Calendar events stay on each phone, separately for each demo profile; they do not sync between phones yet.

The backend must be running to access shared data and videos. Keep and back up
`backend/data/` to preserve the demo. It and `.env.local` are excluded from Git;
other people get their own empty database when they run a fresh copy.

## Run the web version and add it to a phone home screen

The project also exports as a responsive Progressive Web App (PWA). To run it
locally in a desktop browser, use:

```sh
npx expo start --web
```

For a production-style web bundle, run:

```sh
npx expo export --platform web
npx expo serve
```

For phone testing on the same Wi-Fi, start the web server on a reachable host
or deploy the `dist/` folder to an HTTPS host. The FastAPI backend still needs
to be running, and `.env.local` must point to the Mac's Wi-Fi IP rather than
`localhost`.

On iPhone, open the deployed HTTPS address in Safari, tap **Share**, choose
**Add to Home Screen**, and tap **Add**. On Android, open the address in Chrome
and choose **Add to Home screen** or **Install app**. The manifest and icon files
in `public/` provide the standalone home-screen experience.

## Deploy the web version with GitHub Pages

The repository includes `.github/workflows/deploy-pages.yml`. To use it:

1. Create a GitHub repository and push the contents of this project to its
   `main` branch. The repository name becomes part of the Pages URL.
2. In the repository, open **Settings → Pages** and set **Source** to
   **GitHub Actions**.
3. If the backend is hosted online, add a repository variable named
   `EXPO_PUBLIC_API_URL` under **Settings → Secrets and variables → Actions →
   Variables**. Set it to the public HTTPS URL of the FastAPI backend, such as
   `https://api.example.com`. Do not use `localhost` or a private `192.168.x.x`
   address for a public Pages deployment.
4. Push to `main`, or manually run **Deploy TimeCapsule web app to GitHub
   Pages** from the repository's **Actions** tab.

After the workflow finishes, GitHub will show the site URL. It normally follows
this format:

```text
https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY-NAME/
```

Open that URL in Safari on iPhone, then choose **Share → Add to Home Screen**.
GitHub Pages hosts the web frontend only; the FastAPI backend still needs its
own publicly reachable HTTPS hosting for account creation, groups, and shared
data to work outside your local network.
