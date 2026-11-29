import * as fs from 'fs';
import * as path from 'path';
import * as processThis from 'process';
import * as UglifyJS from 'uglify-js';
import { styleText } from 'node:util';
import * as process from "node:child_process";
import chokidar from 'chokidar'; // умного watch

var server: process.ChildProcess | null = null

const srcDir = './';      // Исходная папка
const destDir = './build'; // Папка назначения

const startScript = "index.js"

const ignoredFiles = new Set(["readme.md", "tsconfig.json", "build.js", "js_final.zip", "update_and_release.bat", ".gitignore"]);
const ignoredDirs = new Set([".git", "build", "node_modules", "images_for_readme", ".github"]);

const args = {
  watch: processThis.argv.some((e) => e == "--watch" || e == "-w"),
  clear: processThis.argv.some((e) => e == "--clear" || e == "-c"),
  help: processThis.argv.some((e) => e == "--help" || e == "-h"),
  start: processThis.argv.some((e) => e == "--start" || e == "-s"),
  open: processThis.argv.some((e) => e == "--open" || e == "-o"),
}

function printTips() {
  function getScriptName(): string {
    // В Node.js имя файла можно получить из process.argv[1]
    const path = processThis.argv[0].split(/[\\/]/).pop() + " " + processThis.argv[1].split(/[\\/]/).pop();
    return path || styleText("bold", 'Unknow script name');
  }
  console.log(`Usage ${styleText("blue", getScriptName())}:`);
  console.log(`\t${styleText("green", "--watch -w")} to enable incremental watch mode (TS + Static assets)`);
  console.log(`\t${styleText("green", "--open -o")} to open browser`);
  console.log(`\t${styleText("green", "--start -s")} start server`);
  console.log(`\t${styleText("green", "--clear -c")} to clear build folder`);
  console.log(`\t${styleText("green", "--help -h")} prints this help text`);
}

function deleteFolderInit() {
  var deleteFolderRecursive = function (recursePath: string) {
    if (fs.existsSync(recursePath)) {
      fs.readdirSync(recursePath).forEach(function (file, index) {
        var curPath = path.join(recursePath, file);
        if (fs.lstatSync(curPath).isDirectory()) { // recurse
          deleteFolderRecursive(curPath);
        } else { // delete file
          fs.unlinkSync(curPath);
        }
      });
      fs.rmdirSync(recursePath);
    }
  };
  if (fs.existsSync(destDir)) {
    console.log("Deleting...")
    deleteFolderRecursive(destDir)
    console.log("Deleting complete!")
  } else {
    console.error("Dir not need to be deleted")
  }
}

async function copyFiles(src: string, dest: string) {
  await fs.promises.mkdir(dest, { recursive: true }); // Создаем папку назначения


  const entries = await fs.promises.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.isDirectory() && ignoredDirs.has(entry.name)) {
      continue;
    }

    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      await copyFiles(srcPath, destPath); // Рекурсивно обрабатываем папки
    } else if (!entry.name.endsWith('.ts') && !entry.name.endsWith('.mts')) {

      if (ignoredFiles.has(entry.name.toLowerCase())) {
        continue;
      }
      await fs.promises.copyFile(srcPath, destPath); // Копируем файлы, кроме .ts
      console.log(`Copied: ${srcPath} -> ${destPath}`);
    }
  }
}

async function copyFilesInit() {
  await copyFiles(srcDir, destDir)
  console.log('Copying completed.')
}

function runTsc() {
  console.log("Run tsc...")
  process.execSync("tsc", { stdio: 'inherit' })
  console.log("tsc completed!")
}

function runTscWatch() {
  console.log("Run tsc in --watch mode...")
  process.spawn(
    processThis.execPath,
    [path.resolve("node_modules/typescript/bin/tsc"), "--watch"], { stdio: 'inherit' })
}

function runServer() {

  const startLambda = () => {
    console.log("Run server...")
    const forkArgs = [] as string[]
    if (args.open) {
      forkArgs.push("--open")
    }
    server = process.fork(startScript, forkArgs, {
        cwd: destDir,
        stdio: "inherit"
    })

    server.on("error", console.error);
    server.on("message", console.log)
  };

  if (server &&
      server.exitCode === null &&
      server.signalCode === null
      ) {
    console.log("Stopping server...")
    server?.once("exit", startLambda)
    server.kill()
  } else {
    startLambda()
  }
}


async function miniBuildJsSignle(fullPath: string) {
  const minPath = fullPath.replace(/\.(m?js)$/, '.min.$1');

  console.log(`Minimizing: ${fullPath} -> ${minPath}`);

  try {
    const originalCode = await fs.promises.readFile(fullPath, "utf8");
    const minified = UglifyJS.minify(originalCode, { module: fullPath.endsWith('.mjs') });

    if (minified.error) {
      console.error(`[Uglify Error] inside ${fullPath}:`, minified.error);
      return;
    }

    await fs.promises.writeFile(minPath, minified.code, "utf8");
  } catch (err) {
    console.error(`Failed to minimize ${fullPath}:`, err);
  }
}
async function miniBuildJs() {
  const dir = destDir;

  if (!fs.existsSync(dir)) {
    console.error(`Directory ${dir} does not exist.`);
    return;
  }

  console.log("Minimizing all JS files in build directory...");

  // Рекурсивно читаем все файлы и папки внутри destDir
  // withFileTypes: true позволит легко отсеять папки
  const allFiles = await fs.promises.readdir(dir, { recursive: true, withFileTypes: true });

  await Promise.all(
    allFiles.map(async (entry) => {
      if (entry.isFile() && /\.(m?js)$/.test(entry.name) && !/\.min\.(m?js)$/.test(entry.name)) {

        // entry.parentPath содержит путь к папке файла относительно исходной точки (в Node v20+)
        // Если у вас старая нода, можно собирать путь через path.join(dir, entry.path, entry.name)
        const fullPath = path.join(entry.parentPath || entry.path || dir, entry.name);
        await miniBuildJsSignle(fullPath)
      }
    })
  )
  console.log("Minimizing complete!")
}

function clearBuildDir() {
  var deleteFolderRecursive = function (recursePath: string) {
    if (fs.existsSync(recursePath)) {
      fs.readdirSync(recursePath).forEach(function (file, index) {
        var curPath = path.join(recursePath, file);
        const ignoredFiles = ["build.js", "node_modules", "build", "js_final.zip", "update_and_release.bat", "package.json", "package-lock.json"];

        if (ignoredFiles.includes(curPath.toLowerCase())) {
          return;
        }
        if (fs.lstatSync(curPath).isDirectory()) { // recurse
          deleteFolderRecursive(curPath);
        } else { // delete file
          fs.unlinkSync(curPath);
        }
      });
      fs.rmdirSync(recursePath);
    }
  };
  if (fs.existsSync(destDir)) {
    console.log("Deleting...")
    deleteFolderRecursive(destDir)
    console.log("Deleting complete!")
  } else {
    console.error("Dir not need to be deleted")
  }
}

(async function () {
  if (args.help) {
    printTips()
    return
  }
  deleteFolderInit()

  if (args.clear) {
    try {
      clearBuildDir()
    } catch (e) {
      if (e instanceof Error) {
        console.error(e.name + "\n" + e.message + "\n" + e.stack)
      } else {
        console.error(e);
      }
    }
    console.log("Clearing finished!")
  } else if (args.watch) {
    runTscWatch();
    const watcher = chokidar.watch(srcDir, {
      ignored: [
        ...Array.from(ignoredDirs).map(d => `**/${d}/**`),
        ...Array.from(ignoredFiles).map(f => `**/${f}`)
      ],
      persistent: true,
    })

    async function onChange(srcPath: string) {
      // Если это TS файл — его обработает сам tsc --watch, этот скрипт его игнорирует
      if (srcPath.endsWith('.ts') || srcPath.endsWith('.mts')) return;

      // Вычисляем путь назначения в папке build
      const relativePath = path.relative(srcDir, srcPath);
      const destPath = path.join(destDir, relativePath);
      // Проверяем игнорирование
      const parts = relativePath.split(path.sep);
      if (parts.some(part => ignoredDirs.has(part))) return;
      if (ignoredFiles.has(path.basename(srcPath).toLowerCase())) return;

      try {
        // Создаем директорию, если её нет
        await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
        // Копируем файл
        await fs.promises.copyFile(srcPath, destPath);
        console.log(`[Watch - Copied] ${srcPath} -> ${destPath}`);
      } catch (err) {
        console.error(styleText("red", `[Watch - Error] Failed to process ${srcPath}: ${err}`));
      }

    }
    watcher.on("add", onChange)
    watcher.on("change", onChange)

    async function onBuildChange(srcPath: string) {
      // Если tsc обновил index.js в билде и это не минифицированный файл
      if (/\.(m?js)$/.test(srcPath) && !/\.min\.(m?js)$/.test(srcPath)) {
        console.log(`[Watch] Updated js file: ${srcPath}. Reminifying...`);
        await miniBuildJsSignle(srcPath);
      }

      if (
        args.start &&
        path.resolve(srcPath) === path.resolve(destDir, startScript)
      ) {
        runServer()
      }
    }

    // Дополнительный трюк: отслеживаем, когда сам TSC обновляет скомпилированные .js файлы в папке build, 
    // чтобы автоматически перезапускать минификацию ТОЛЬКО для них!
    const buildWatcher = chokidar.watch(destDir, { persistent: true });
    buildWatcher.on('change', onBuildChange);
    buildWatcher.on('add', onBuildChange);

    if (args.start) {
      runServer()
    }

  } else {
    await copyFilesInit()
    runTsc()
    await miniBuildJs()
    console.log("Finish!")
  }

  if (args.start) {
    runServer()
  }

})().catch(console.error);