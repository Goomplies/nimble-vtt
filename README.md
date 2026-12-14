# Nimble VTT

A minimalist virtual tabletop for the **Nimble RPG (3.0 rules)**. The GM creates a table and sends players one link. Players need no accounts and nothing to install.

![GM view](docs/9-gm-combat.png)

## Get it running in 5 steps (no coding)

1. **Get the code on GitHub.** This repository is it. If you are reading this on GitHub, you are done with step 1.
2. **Make a free account at [render.com](https://render.com)** and sign in with GitHub.
3. **Click the button below** (or in Render: *New → Blueprint* and pick this repository). Render reads `render.yaml` and sets everything up. Wait 2–3 minutes for the first build.

   [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy)

4. **Open your new site** (Render shows a link like `https://nimble-vtt-xxxx.onrender.com`) and click **Create a table**. The address you land on is your **GM link**. Bookmark it and keep it private.
5. **Click Invite** in the top bar and send the **player link** to your group. Players type a name, pick their hero, and play. No accounts and no installs. Phones and tablets work too.

**About cost.** `render.yaml` asks for Render's paid *Starter* plan because it includes a small disk that keeps your campaigns safe. On the *Free* plan the app works the same, but it falls asleep when nobody uses it, and **everything you made is wiped** when it restarts. If you try the free plan, use **Invite → Download backup** after every session.

**Running a session.** Open the **Session** tab: it has a checklist, a place for last session's recap, and one **Start session** button. That button puts every hero on the map, posts the recap, and starts the clock. **End session** posts a summary and offers a backup.

## What's in it

- **Map**: grid room painter, walls and doors, uploaded battle maps, line of sight and fog of war. Players' browsers only ever receive the parts of an uploaded map they have explored.
- **Heroes**: full Nimble sheets with all 11 classes, class resources (Fury Dice, Combat Dice, Judgment Dice, Sneak Attack, Momentum…), one-click abilities with use tracking, and a 1–0 **hotbar**.
- **Monsters**: the GM's Guide bestiary, including the legendary bosses, with one-click saves, an encounter builder with the Nimble budget, and hidden placement for ambushes.
- **Combat**: Nimble initiative (one digit = 1 action, two digits = 2, 20+ or a natural 20 = 3), action pips, spell area previews, damage with armor.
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

## Other hosts

**Fly.io or any Docker host**:
```bash
fly launch --dockerfile Dockerfile    # then: fly volumes create data --size 1, mounted at /data
```

`PORT` and `DATA_DIR` are the only settings.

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
| `V` select · `M` measure · `P` paint rooms · `W` walls · `F` fog brush | Board tools (left rail) |
| Right-drag / space-drag, wheel | Pan, zoom |
| Double-click door | Open / close |
| Alt+click (long-press on touch) | Ping |
| `1`–`0` | Use hotbar slot (☆ on the sheet pins things there) |
| Session tab → **Start session** | Places heroes, posts the recap |
| `Del` | Delete selected tokens |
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
