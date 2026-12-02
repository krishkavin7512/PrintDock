<div align="center">

<img src="build/icon.png" width="96" alt="PrintDock icon">

# 🖨️ PrintDock

### One window for the family printer. *Scan, print, ink and upkeep for the Canon PIXMA G4780, over Wi-Fi.*

**A Windows desktop app that talks straight to the printer with the open IPP and eSCL protocols, with no Canon software needed.**<br>

🌐 **Website & download:** [krishkavin7512.github.io/PrintDock](https://krishkavin7512.github.io/PrintDock/)<br>
It scans the feeder to one searchable PDF in English and Tamil, prints PDFs, photos and Office files at the printer's native 600 dpi, shows ink and waste-ink levels, and alerts the family's phones when something needs attention.

![Electron](https://img.shields.io/badge/Electron-45-47848F?style=for-the-badge&logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![IPP](https://img.shields.io/badge/Printing-IPP_Everywhere-0F6F7D?style=for-the-badge)
![eSCL](https://img.shields.io/badge/Scanning-eSCL_(AirScan)-0F6F7D?style=for-the-badge)
![Tesseract](https://img.shields.io/badge/OCR-Tesseract_·_English_+_Tamil-3A7D44?style=for-the-badge)
![Tests](https://img.shields.io/badge/Tests-28_passing-1D8A4E?style=for-the-badge&logo=vitest&logoColor=white)

<img src="docs/screenshots/home.png" alt="PrintDock home screen with live status, ink tanks and quick actions" width="92%">

**Download:** [latest installer from Releases](https://github.com/krishkavin7512/PrintDock/releases/latest)<br>
[The idea](#idea) · [What it does](#features) · [Scanning](#scan) · [Printing](#print) · [Alerts](#alerts) · [How it works](#built) · [Screenshots](#screenshots) · [Run it](#run) · [About](#about)

</div>

---

## 📌 At a glance

| 🖥️ Screens | 🔌 Printer protocols | 🧾 Print resolution | 🔤 OCR languages | 🧪 Tests | 📦 Canon software needed |
|:---:|:---:|:---:|:---:|:---:|:---:|
| **8** | **3** | **600 dpi** | **2** | **28** | **None** |

---

<a id="idea"></a>
## 💡 The idea

Our house has one Canon PIXMA G4780 (an ink-tank all-in-one that reports itself as the *G4080 series*) and three people who print and scan from different PCs.
Canon's own tools are split across five programs, need their drivers on every machine, and get confused about the printer's network address after a power cut.

The printer itself already speaks open standards. It accepts print jobs over **IPP Everywhere**, scans over **eSCL** (the protocol behind AirScan and Mopria), and reports ink, paper and errors on request.
PrintDock is a single app built directly on those, so every PC in the house gets the same scanner, printer and status screen with nothing else to install.
Maintenance and power settings go through the printer's own password-protected web interface over HTTPS: PrintDock keeps only an encrypted hash of the password and pins the printer's certificate on first login.

| | Job | How PrintDock does it |
|:---:|---|---|
| 📄 | **Scan** | eSCL jobs from the glass or the 35-sheet feeder, cleaned up and saved as searchable PDFs |
| 🖨️ | **Print** | Renders every page itself at 600 dpi and sends PWG raster over IPP, double-sided and borderless included |
| 💧 | **Watch** | Polls ink, waste-ink, paper and error states, and turns them into alerts on the PC and the phone |
| 🔧 | **Look after** | Nozzle check, cleaning, deep cleaning, head alignment, roller and bottom-plate cleaning run from the app, plus a test page |

---

<a id="features"></a>
## ✨ What it does

| Screen | What you get |
|---|---|
| 🏠 **Home** | Live state, the four ink tanks with their lower-limit line, the maintenance-cartridge level, the paper loaded, pages waiting in the feeder, Wi-Fi strength, "Find my printer" (it beeps), and recent activity |
| 📄 **Scan** | Saved profiles, feeder or glass, colour or B&W, 75–600 dpi. Double-sided stacks in two passes with a 3D guide for putting the stack back; pages are paired, turned upright, put in order from their page numbers and cleared of blank sides automatically. Full-screen viewer, rotate, crop, reorder, reverse, delete and copy-text; unsaved scans survive a restart |
| 🖨️ **Print** | Drag-and-drop PDFs, images, Word, Excel and PowerPoint; copies, page ranges, double-sided (with animated "one side / book / flip up" choices and a preview of your own pages turning), colour, quality, paper size and type, borderless, fit; one-click presets and photo layouts; a time estimate that learns from your real jobs |
| 📋 **Jobs & history** | The printer's live queue from every device, with cancel; this PC's prints and scans, with reprint and show-in-folder |
| 🔧 **Maintenance** | Nozzle check, cleaning, deep cleaning, print head alignment, roller cleaning and bottom plate cleaning, each walked through step by step and started only by your click; test page, a double-sided check, ink and waste-ink levels |
| ⚙️ **Printer settings** | Switch on when you print, switch off after 15 min – 4 h idle, quiet mode; model, firmware, Wi-Fi signal and link quality, up-time, every paper size and type the printer supports |
| 📊 **Usage & ink** | Pages printed (colour vs B&W) and scanned per month, and each ink's level over time, with a table view |
| 🎛️ **App settings** | Printer address with automatic network search, theme, start with Windows, alerts, phone push, Home Assistant webhook, profiles and presets, auto-update |

---

<a id="scan"></a>
## 📄 Scanning

1. Pick a profile (*Document to PDF*, *Colour document*, *ID card*, *Photo*, or your own) and press **Scan**.
2. Pages stream in while the feeder runs, about 8 seconds a page at 200 dpi over Wi-Fi.
3. Each page is cleaned up as it lands:

| Clean-up | How |
|---|---|
| ↕️ **Upside-down pages turned round** | Tesseract's orientation detection (OSD) spots pages fed the wrong way and turns them before OCR |
| 📐 **Crooked pages straightened** | Text lines are projected at angles from -4° to 4°; the sharpest histogram gives the skew |
| ⬜ **Blank pages removed** | A page is blank when almost nothing inside the margins is darker than the paper |
| 🔁 **Double-sided stacks** | The feeder is one-sided, so PrintDock scans the fronts, asks you to flip the stack, scans the backs and interleaves them |
| 🔎 **Searchable PDF** | Tesseract reads English and Tamil and lays an invisible text layer over each page image |
| 🎯 **Glass preview** | A quick 75 dpi pass lets you drag a box around a receipt or photo, then only that area is scanned |

Scanned files are named from a pattern such as `{name} {date} {time}` and saved to each person's own folder. **Copy file to share** puts the PDF itself on the clipboard, ready to paste into WhatsApp or Gmail.

---

<a id="print"></a>
## 🖨️ Printing

The G4780 accepts only raster pages (`image/pwg-raster` or `image/urf` at 600 × 600 dpi) and one document per job, so PrintDock does the rendering itself:

```mermaid
flowchart LR
    A["PDF · image · Word/Excel/PowerPoint"] -->|"Office → PDF with the PC's Microsoft Office"| B["pdf.js"]
    B --> C["600 dpi strips<br/>1024 rows at a time"]
    C --> D["PWG raster encoder<br/>line-repeat + run-length"]
    D --> E["IPP Print-Job<br/>sides · colour · quality · media-col"]
    E --> F["🖨️ G4780"]
```

- **Double-sided:** the printer reports `pwg-raster-document-sheet-back = rotated`, so every back page of a long-edge job is rendered upside down before encoding. A one-sheet test proves it comes out the right way up.
- **Copies are collated** by repeating the pages in the raster, with a blank back added when a double-sided copy has an odd page count.
- **Borderless** sets all four `media-col` margins to 0 on photo paper sizes.
- **Photo layouts:** 51 × 51 mm Indian passport photos, 35 × 45 mm visa/ID photos, stamp size, 4 × 6 in borderless, two-per-A4 and contact sheets.

---

<a id="alerts"></a>
## 🔔 Alerts

| Alert | When |
|---|---|
| 💧 Ink low | A tank reaches the printer's low mark (re-arms only after a refill) |
| 🗑️ Waste ink | The MC-G07 maintenance cartridge passes 80 % |
| ⚠️ Problems | Paper jam, out of paper, cover open, and the other IPP `printer-state-reasons` |
| 📴 Offline / back online | The printer stops answering, and when it returns |
| ✅ Job done · scan saved | Optional |

Alerts go to Windows notifications, to phones through **[ntfy](https://ntfy.sh)** (each install gets a private random topic, with a QR code to subscribe), and to a **Home Assistant webhook** as JSON with the ink levels, so an automation can make Alexa say *"black ink is low"*.

---

<a id="built"></a>
## ⚙️ How it's built

```mermaid
flowchart TB
    subgraph Renderer["Renderer (React)"]
      UI["8 screens"] --> R["pdf.js + canvas<br/>render & clean-up"]
      R --> PWG["PWG raster encoder"]
    end
    subgraph Main["Main process (Node)"]
      IPP["IPP client<br/>status · jobs · print"]
      ESCL["eSCL client<br/>scan jobs"]
      OCR["Tesseract<br/>OCR + orientation"]
      MON["Monitor<br/>polling · mDNS"]
      NOTIFY["Alerts<br/>toast · ntfy · webhook"]
    end
    PWG -->|IPC chunks| IPP
    UI <-->|IPC| ESCL
    UI <-->|IPC| OCR
    MON --> NOTIFY
    IPP --> P["🖨️ 192.168.1.14:631"]
    ESCL --> P2["🖨️ /eSCL"]
```

| File | What it does |
|---|---|
| [`src/shared/ipp.ts`](src/shared/ipp.ts) | IPP/2.0 message codec (RFC 8010), including collections for `media-col` |
| [`src/shared/pwg.ts`](src/shared/pwg.ts) | PWG raster writer: 1796-byte page headers and the line-repeat + PackBits-style compression |
| [`src/shared/escl.ts`](src/shared/escl.ts) | eSCL scan-settings builder and capability/status parsers |
| [`src/main/printer/ipp-client.ts`](src/main/printer/ipp-client.ts) | Status, capabilities, jobs, cancel, identify, and the streaming Print-Job upload |
| [`src/main/printer/escl-client.ts`](src/main/printer/escl-client.ts) | Scan jobs: `POST /ScanJobs`, then `NextDocument` until the feeder is empty |
| [`src/main/printer/monitor.ts`](src/main/printer/monitor.ts) | Polling, offline detection, and finding the printer again by mDNS if its address changes |
| [`src/main/services/pdf.ts`](src/main/services/pdf.ts) | Searchable PDFs with pdf-lib + Tesseract, and upside-down page detection |
| [`src/main/services/notify.ts`](src/main/services/notify.ts) | Alert rules with hysteresis, Windows notifications, ntfy and the Home Assistant webhook |
| [`src/renderer/src/lib/printing.ts`](src/renderer/src/lib/printing.ts) | Plans the sheet faces (copies, blank backs) and renders each one in 600 dpi strips |
| [`src/renderer/src/lib/imaging.ts`](src/renderer/src/lib/imaging.ts) | Rotate, crop, straighten, blank-page detection, double-sided interleaving |
| [`src/renderer/src/lib/testpage.ts`](src/renderer/src/lib/testpage.ts) | The test page and its double-sided check, drawn straight onto the raster |
| [`scripts/make-icons.mjs`](scripts/make-icons.mjs) | Draws the app and tray icons with signed-distance shapes |

**Small details**

- Settings, presets, scan folders and history live in each Windows user's `%APPDATA%\PrintDock`, so every family member has their own.
- The printer's address is reserved on the router; if it ever moves, PrintDock finds it again over mDNS by its UUID.
- IPP reports unknown levels as `-2`; PrintDock shows "Not reported" instead of a fake 0 %.
- Dark and light themes follow Windows, with the title bar recoloured to match.

---

<a id="screenshots"></a>
## 🖼️ Screenshots

| | |
|:---:|:---:|
| <img src="docs/screenshots/scan.png" alt="Scan screen"><br>**Scan** (feeder, profiles, clean-up) | <img src="docs/screenshots/print.png" alt="Print screen"><br>**Print** (preview, presets, options) |
| <img src="docs/screenshots/maintenance.png" alt="Maintenance screen"><br>**Maintenance** (test page, fix-it guide) | <img src="docs/screenshots/stats.png" alt="Usage and ink screen"><br>**Usage & ink** |
| <img src="docs/screenshots/jobs.png" alt="Jobs and history screen"><br>**Jobs & history** | <img src="docs/screenshots/printer.png" alt="Printer settings screen"><br>**Printer settings** |

---

<a id="run"></a>
## ▶️ Run it

**Use it:** download `PrintDock-Setup-x.y.z.exe` from [Releases](https://github.com/krishkavin7512/PrintDock/releases) and run it. The installer isn't code-signed, so Windows SmartScreen asks first: choose **More info → Run anyway**. After that it updates itself from GitHub.

**Build it:**

```bash
git clone https://github.com/krishkavin7512/PrintDock.git
cd PrintDock
npm install           # also run "node node_modules/electron/install.js" if Electron's binary is missing
npm run dev           # copies pdf.js assets, downloads the OCR models, starts the app
npm test              # unit tests: IPP codec, PWG raster, eSCL, page order, time estimates, helpers
node scripts/test-sheets.mjs                     # 5-sheet double-sided test print (2 sides upside down, 2 blank)
node scripts/check-scan.mjs "<scanned PDF>"      # checks a scan of it: order, orientation, blanks
$env:PRINTER = "192.168.1.14"; npx vitest run test/live.test.ts   # read-only checks against a real printer
npm run dist          # Windows installer in release/
```

```
src/
  shared/    ipp.ts  pwg.ts  escl.ts  media.ts  reasons.ts  defaults.ts  types.ts
  main/      index.ts  store.ts  tray.ts  updater.ts
             printer/   ipp-client.ts  escl-client.ts  monitor.ts  discovery.ts  rui.ts  http.ts
             services/  scan.ts  print.ts  pdf.ts  office.ts  notify.ts
  preload/   index.ts  api.d.ts
  renderer/  src/pages (8 screens)  src/lib (document, printing, imaging, layouts, testpage)
scripts/     make-icons.mjs  prepare-assets.mjs  sample-pdf.mjs
test/        ipp  pwg  shared  live
```

---

<a id="about"></a>
## 🎓 About the project

| | |
|---|---|
| **Printer** | Canon PIXMA G4780 (G4080 series), firmware 1.040, on home Wi-Fi |
| **Why** | One app for the whole family instead of five Canon utilities and a driver on every PC |
| **Platform** | Windows 10/11; phone and iPad web version planned for the home server |
| **Author** | Kavin Krish |
| **Licence** | MIT |

---

## 📄 Credits

- [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0) renders PDFs; [pdf-lib](https://pdf-lib.js.org/) (MIT) writes them.
- [Tesseract](https://github.com/tesseract-ocr/tesseract) via [tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0); English and Tamil models from `tessdata_fast`, orientation model from `tessdata`.
- [Electron](https://www.electronjs.org/), [electron-vite](https://electron-vite.org/), [React](https://react.dev/), [Lucide](https://lucide.dev/) icons, [bonjour-service](https://github.com/onlxltd/bonjour-service) for mDNS, [ntfy](https://ntfy.sh) for phone alerts.
- Protocols: IPP/2.0 (RFC 8010/8011), PWG 5102.4 raster, eSCL, and the printer's own web interface for maintenance and settings.
- Canon, PIXMA and MegaTank are trademarks of Canon Inc. PrintDock is an independent project and isn't affiliated with Canon.
