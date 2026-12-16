# Nimble VTT

A minimalist virtual tabletop for the **Nimble RPG (3.0 rules)**. The GM creates a table and sends players one link. Players need no accounts and nothing to install.

![GM view](docs/9-gm-combat.png)

## Get it running in 5 steps (no coding)

1. **Get the code on GitHub.** This repository is it. If you are reading this on GitHub, you are done with step 1.
2. **Make a free account at [render.com](https://render.com)** and sign in with GitHub.
3. **Click the button below** (or in Render: *New → Blueprint* and pick this repository). Render reads `render.yaml` and sets everything up. Wait 2–3 minutes for the first build.

   [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy)

4. **Open your new site** (Render shows a link like `https://nimble-vtt-xxxx.onrender.com`) and click **Create a table**. The address you land on is your **GM link**. Bookmark it and keep it private.
5. **Click Invite** in the top bar and press **Copy an invite message**. It holds the player link and a short **join code** (like `KQ7-4PX`). Players open the link, or type the code in the [Windows app](#the-windows-app) or on your site's start page. They pick a name and a hero and play. No accounts. Phones and tablets work too.

**About cost.** `render.yaml` asks for Render's paid *Starter* plan because it includes a small disk that keeps your campaigns safe. On the *Free* plan the app works the same, but it falls asleep when nobody uses it, and **the server's files are wiped** when it wakes up. Turn on the **Drive backup** below and the free plan is safe: every table is copied to your Google Drive as you play and brought back automatically on start-up. Use *New → Blueprint* with **Blueprint Path** `render-free.yaml` for the free setup.

**Running a session.** Open the **Session** tab: it has a checklist, a place for last session's recap, and one **Start session** button. That button puts every hero on the map, posts the recap, and starts the clock. **End session** posts a summary and offers a backup.

## What's in it

- **Map**: grid room painter, walls and doors, uploaded battle maps, line of sight and fog of war. Players' browsers only ever receive the parts of an uploaded map they have explored.
- **Heroes**: full Nimble sheets with all 11 classes, class resources (Fury Dice, Combat Dice, Judgment Dice, Sneak Attack, Momentum…), one-click abilities with use tracking, and a 1–0 **hotbar**.
- **Monsters**: the GM's Guide bestiary, including the legendary bosses, with one-click saves, an encounter builder with the Nimble budget, and hidden placement for ambushes.
- **Combat**: Nimble initiative (one digit = 1 action, two digits = 2, 20+ or a natural 20 = 3), action pips, spell area previews, damage with armor.
- **Spell areas**: drop a burst, cone or line, roll every target's save in one click, and apply full or half damage to the whole group (`A` for any area, or the button on a spell card).
- **Drawing**: pen, text notes and an eraser on the map for everyone (`D`). GM drawings can stay secret until revealed with 👁.
- **Sound**: rain, wind, fire, cave and night ambience, plus your own music, all in sync for every player (GM: Notes tab → Music). Each player has their own volume.
- **Heroes as files**: export a hero to a file and import it into another table.
- **Backups**: automatic copies to Google Drive, a one-click download, and **Restore from file…** in the Session tab to go back to any saved copy.
- **First-visit tour**: a short guided tour for new players and GMs (replay it with **?** in the top bar).
- **Table**: custom photo pucks for players and the GM, a voice/video link button, rules and spell search with keyword lookups, and phone layout.

![Player view](docs/10-player-sheet.png)

## Run it on your own computer

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm start            # then open http://localhost:3000
```

Click **Try the demo table** for a ready-made goblin dungeon with two heroes, or **Create a table** to start fresh.

- **GM link**: `/c/<id>?gm=<key>`. Keep it secret; your browser remembers it after the first visit.
- **Player link**: `/c/<id>`. Share it with your group (use **Invite** in the top bar).

Campaigns are saved as JSON in `data/` (or wherever `$DATA_DIR` points). Use **Invite → Download backup** for a copy.

## The Windows app

Players and GMs who prefer an app to a browser tab can install **Nimble VTT for Windows** from the [Releases page](https://github.com/Goomplies/nimble-vtt/releases/latest) (`Nimble-VTT-Setup-….exe`).

- **Joining**: type the code from your GM and press **Join**. The very first time, paste your GM's invite link instead, so the app learns which site your group uses; after that the code is enough. Your tables are listed on the start screen for next time.
- **GMs**: "Run a game" creates a new table on the site. The app remembers your GM access on that computer. **Table → Start screen** (Ctrl+H) switches tables.
- **Windows warning**: the app is not code-signed (that costs money every year), so the first time Windows may say *"Windows protected your PC"*. Click **More info → Run anyway**.
- The app is a window onto your site, so it is always the same version as the site and needs the site to be online.

**Pointing the app at your site (once, after you deploy)**: on GitHub open **Settings → Secrets and variables → Actions → Variables**, add `NIMBLE_SERVER` = your site address (e.g. `https://nimble-vtt-xxxx.onrender.com`), then go to **Actions → desktop app → Run workflow**. The new download then connects to your site without asking. To make a new version, change `version` in `desktop/package.json` and push a tag such as `v0.3.0`.

To run the app from the code: `cd desktop && npm install && npm start`.

## Drive backup (recommended)

Your tables can be copied to a folder in your Google Drive automatically. It is free and takes about five minutes.

1. Make a folder in Google Drive for the backups and open it. The folder ID is the last part of its address: `drive.google.com/drive/folders/`**`THIS_PART`**.
2. Go to [script.google.com](https://script.google.com), click **New project**, delete what is there, and paste in all of [`tools/drive-backup.gs`](tools/drive-backup.gs).
3. At the top of the script, put your folder ID in `FOLDER_ID`, and a long random password of your choice in `TOKEN` (for example 30 random letters and numbers). Click **Save**.
4. Click **Deploy → New deployment**, choose the type **Web app**, set *Execute as* **Me** and *Who has access* **Anyone**, then **Deploy**. Google asks you to allow access to your Drive: click through (*Advanced → Go to project* if it warns that the app is unverified; it is your own script).
5. Copy the **Web app URL** (it ends in `/exec`).
6. In Render, open your service → **Environment**, and add `BACKUP_URL` = that link and `BACKUP_TOKEN` = the same password as `TOKEN`. Save; Render restarts the app.

The **Session** tab then shows "Saved to Google Drive automatically" and a **Back up now** button. On Drive you get one file per table, a daily copy in `History/` (kept for 30 days), and your maps, photos and music in `Uploads/`. "Anyone" access only lets someone with the secret link *and* the password talk to the script, and the script only touches that one folder.

Demo tables are never backed up.

## Other hosts

**Fly.io or any Docker host**:
```bash
fly launch --dockerfile Dockerfile    # then: fly volumes create data --size 1, mounted at /data
```

`PORT` and `DATA_DIR` are the main settings; `BACKUP_URL` and `BACKUP_TOKEN` turn on the Drive backup.

## Updating the rules content

The game text lives in `content/*.json`. It is generated from the PDFs in `source/`. The class PDFs go in `source/classes/`.

```bash
pip install pdfplumber      # pdftotext (poppler-utils) is also required
npm run extract
```

`source/` is git-ignored so the books are never redistributed.

## GM cheat sheet

| Key / action | What it does |
|---|---|
| `V` select · `M` measure · `P` paint rooms · `W` walls · `F` fog brush · `D` draw | Board tools (left rail) |
| `A` | Area tool: place a burst/cone/line, roll saves, apply damage |
| Right-drag / space-drag, wheel | Pan, zoom |
| Double-click door | Open / close |
| Alt+click (long-press on touch) | Ping |
| `1`–`0` | Use hotbar slot (☆ on the sheet pins things there) |
| Session tab → **Start session** | Places heroes, posts the recap |
| Invite → **join code** | Short code for the app / start page; **New code** retires the old one |
| `Del` | Delete selected tokens |
| Notes tab → **Music** | Ambience sliders and your own tracks for everyone |
| Hero tab → **⤓ Export / ⤒ Import** | Save a hero to a file, or bring one in |
| Painting **Floor** | Builds the walls automatically |
| Bestiary → **Place hidden** | Ambush monsters that players can't see until you reveal them |
| Encounters → **Deploy** | Drops a saved encounter on the map |
| **View as players** | Shows exactly what your players see |
| Chat `/r 2d6+3`, `/gr` (GM only), `/w gm …` | Roll, blind roll, whisper |

## Tests

```bash
npm test
```

## License

Nimble VTT is an independent product published under the Nimble 3rd Party Creator License. Nimble TTRPG © Nimble Co. If you enjoy Nimble, please support the game by buying the official content.
