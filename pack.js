const fs = require('node:fs');
const archiver = require('archiver');
const path = require('path');
const childProcess = require('child_process');

const distPath = path.join(__dirname, 'dist');
const sourcePath = path.join(__dirname, 'dist', 'js');
const staticPath = path.join(__dirname, 'src', 'static');

// Getting the version from the package.json
const versionBuffer = childProcess.execSync('npm pkg get version --parseable', {
    encoding: 'utf8',
});
const version = JSON.parse(versionBuffer);
// Local time of this build, to tell builds of the same version apart.
const now = new Date();
const pad = (value) => String(value).padStart(2, '0');
const buildTime = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
const versionName = `${version} (${buildTime})`;
console.log(`Packing version: ${versionName}`);

const platformNames = ['firefox', 'chrome'];
for (const platformName of platformNames) {
    console.log(`Packing plugin for ${platformName}...`);
    const platformDistPath = path.join(distPath, platformName);
    const platformSourceDistPath = path.join(distPath, platformName, 'js');
    const platformDistManifestPath = path.join(
        distPath,
        platformName,
        'manifest.json'
    );
    const platformManifestPath = path.join(
        __dirname,
        'src',
        'manifest',
        `${platformName}.json`
    );
    const platformZipPath = path.join(distPath, platformName + '.zip');

    // Clear output directory
    fs.rmSync(platformDistPath, { recursive: true, force: true });
    fs.mkdirSync(platformDistPath);
    if (fs.existsSync(platformZipPath)) {
        fs.rmSync(platformZipPath);
    }

    // Copy content. TypeScript must be compiled by now.
    fs.cpSync(staticPath, platformDistPath, { recursive: true });
    fs.cpSync(sourcePath, platformSourceDistPath, { recursive: true });

    // Copy manifest and replacing the version.
    let manifest = fs.readFileSync(platformManifestPath, 'utf8');
    manifest = manifest.replace('{VERSION}', version);
    // Only Chrome supports `version_name`. `version` itself may only contain numbers.
    if (platformName === 'chrome') {
        const data = JSON.parse(manifest);
        data.version_name = versionName;
        manifest = JSON.stringify(data, null, 4);
    }
    fs.writeFileSync(platformDistManifestPath, manifest);

    // Creating zip file from plugin.
    const zip = archiver('zip', {});
    const output = fs.createWriteStream(platformZipPath);

    zip.directory(platformDistPath, false);

    zip.pipe(output);
    zip.finalize().then(() => {
        console.log(`Zip file created: ${platformZipPath}`);
    });
}
