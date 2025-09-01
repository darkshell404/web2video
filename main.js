// main.js
const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const puppeteer = require("puppeteer");
const ffmpeg = require("fluent-ffmpeg");

let mainWindow;

// Percorso FFmpeg incluso nel build
const ffmpegPath = path.join(__dirname, "..", "ffmpeg", "ffmpeg.exe");

app.on("ready", () => {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  mainWindow.loadFile("index.html");
});

ipcMain.handle("export-video", async (event, { code, duration, fps }) => {
  try {
    // Usa la temp directory utente (scrivibile anche dopo installazione)
    const tempHtml = path.join(os.tmpdir(), "web2video_temp.html");
    const htmlContent = `
<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="UTF-8">
<style>body{margin:0;padding:0;overflow:hidden}</style>
</head>
<body>
${code}
</body>
</html>
`;
    fs.writeFileSync(tempHtml, htmlContent, "utf8");

    // Cartella fotogrammi in temp
    const framesDir = path.join(os.tmpdir(), "web2video_frames");
    if (fs.existsSync(framesDir)) fs.rmSync(framesDir, { recursive: true, force: true });
    fs.mkdirSync(framesDir, { recursive: true });

    const totalFrames = duration * fps;

    const browser = await puppeteer.launch({
      headless: true,
      defaultViewport: { width: 1280, height: 720 }
    });
    const page = await browser.newPage();
    await page.goto("file://" + tempHtml);

    for (let i = 0; i < totalFrames; i++) {
      const framePath = path.join(framesDir, `frame_${String(i).padStart(4, "0")}.png`);
      await page.screenshot({ path: framePath });
      const percent = Math.round(((i + 1) / totalFrames) * 50);
      event.sender.send("progress-frame", percent);
      await new Promise(r => setTimeout(r, 1000 / fps));
    }
    await browser.close();

    const framesCount = fs.readdirSync(framesDir).filter(f => f.endsWith(".png")).length;
    if (framesCount === 0) throw new Error("Nessun frame catturato.");

    const savePath = dialog.showSaveDialogSync(mainWindow, {
      title: "Salva Video",
      defaultPath: "output.mp4",
      filters: [{ name: "Video", extensions: ["mp4"] }]
    });
    if (!savePath) return null;

    ffmpeg.setFfmpegPath(ffmpegPath);

    return new Promise((resolve, reject) => {
      ffmpeg(path.join(framesDir, "frame_%04d.png"))
        .inputFPS(fps)
        .videoCodec("libx264")
        .format("mp4")
        .outputOptions([
          "-pix_fmt yuv420p",
          "-movflags +faststart",
          "-profile:v baseline"
        ])
        .output(savePath)
        .on("progress", progress => {
          const pct = 50 + Math.round(progress.percent / 2);
          event.sender.send("progress-frame", pct);
        })
        .on("end", () => resolve(savePath))
        .on("error", reject)
        .run();
    });

  } catch (err) {
    console.error("Errore:", err);
    dialog.showErrorBox("Errore", err.message || "Errore sconosciuto");
    return null;
  }
});