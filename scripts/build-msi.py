"""Build the current user's Windows x64 MSI from a freshly packaged desktop."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import uuid
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]
UPGRADE = uuid.UUID("72112166-182c-45ec-8075-52416cc2621c")
NS = "http://schemas.microsoft.com/wix/2006/wi"
ET.register_namespace("", NS)


def node(parent, tag, **attrs):
    return ET.SubElement(parent, f"{{{NS}}}{tag}", attrs)


def ident(prefix, name):
    return prefix + hashlib.sha256(name.encode()).hexdigest()[:28]


def payload(app, work, version):
    package = json.loads((app / "resources/app/package.json").read_text("utf8"))
    if package["version"] != version or package["main"] != "apps/desktop/entry.cjs":
        raise ValueError("Rebuild the portable application before building the MSI")
    settings = json.loads((app / "resources/app/apps/desktop/service.json").read_text("utf8"))
    if not settings.get("baseUrl"):
        raise ValueError("Set WENWEN_SERVICE_URL to the release gateway and run npm run package first")
    files = {}

    def add(name, source=None):
        source = source or app / name
        if not source.is_file() or source.is_symlink():
            raise ValueError(f"Missing or invalid input: {source}")
        files[name] = source

    electron = json.loads((ROOT / "package.json").read_text("utf8"))["devDependencies"]["electron"]
    with zipfile.ZipFile(ROOT / ".cache/electron" / f"electron-v{electron}-win32-x64.zip") as archive:
        for member in archive.infolist():
            name = member.filename
            if member.is_dir() or name == "resources/default_app.asar":
                continue
            add("LittleTreehole.exe" if name == "electron.exe" else name)
    tracked = subprocess.check_output(["git", "ls-files", "-z", "--", "apps/desktop", "packages"], cwd=ROOT)
    for item in tracked.decode().split("\0"):
        if item:
            add("resources/app/" + item)
    for name in ["model.int8.onnx", "tokens.txt", "README.md"]:
        add("resources/app/packages/modules/voice/model/" + name)
    add("resources/app/package.json")
    for package_name in ["sherpa-onnx-node", "sherpa-onnx-win-x64"]:
        folder = app / "resources/app/node_modules" / package_name
        # These two locked runtime packages ship flat distributions.
        for source in sorted(folder.iterdir()):
            if source.is_file() and (source.suffix in (".js", ".dll", ".node") or source.name in ("README.md", "package.json", "LICENSE")):
                add(source.relative_to(app).as_posix())
    add("动作试映.html")
    add("安装版使用说明.txt", ROOT / "docs/安装版使用说明.txt")
    for name in ["sherpa-onnx-LICENSE.txt", "onnxruntime-LICENSE.txt", "onnxruntime-ThirdPartyNotices.txt"]:
        add("licenses/" + name, ROOT / "docs/licenses" / name)
    marker = work / "installed.flag"
    marker.write_text("Wenwen Windows Installer\n", encoding="ascii")
    add("resources/installed.flag", marker)
    return files


def build():
    version = json.loads((ROOT / "package.json").read_text("utf8"))["version"]
    out = ROOT / "dist" / ("v" + version)
    app = out / "LittleTreehole-win32-x64"
    wix = Path(os.environ.get("WENWEN_WIX_BIN", ROOT / ".cache/wix-3.14.1"))
    with tempfile.TemporaryDirectory(dir=ROOT / ".cache") as temp:
        work = Path(temp)
        files = payload(app, work, version)
        doc = ET.Element(f"{{{NS}}}Wix")
        product = node(doc, "Product", Id=str(uuid.uuid5(UPGRADE, "product:" + version)),
                       UpgradeCode=str(UPGRADE), Name="问问", Manufacturer="Wenwen",
                       Language="2052", Codepage="936", Version=version)
        node(product, "Package", InstallerVersion="500", Compressed="yes",
             InstallScope="perUser", Platform="x64", SummaryCodepage="936")
        node(product, "MajorUpgrade", DowngradeErrorMessage="已安装更高版本的问问。",
             Schedule="afterInstallInitialize")
        node(product, "MediaTemplate", EmbedCab="yes", CompressionLevel="medium")
        node(product, "Icon", Id="Wenwen.ico", SourceFile=str(ROOT / "apps/desktop/assets/wenwen.ico"))
        node(product, "Property", Id="ARPPRODUCTICON", Value="Wenwen.ico")
        target = node(product, "Directory", Id="TARGETDIR", Name="SourceDir")
        node(target, "Directory", Id="ProgramMenuFolder")
        local = node(target, "Directory", Id="LocalAppDataFolder")
        programs = node(local, "Directory", Id="ProgramsDir", Name="Programs")
        directories = {"": node(programs, "Directory", Id="INSTALLDIR", Name="Wenwen")}
        feature = node(product, "Feature", Id="Desktop", Title="问问桌面端", Level="1")
        for rel, source in sorted(files.items()):
            folder = ""
            for part in rel.split("/")[:-1]:
                parent = directories[folder]
                folder = (folder + "/" + part).lstrip("/")
                if folder not in directories:
                    directories[folder] = node(parent, "Directory", Id=ident("D", folder), Name=part)
            cid = ident("C", rel)
            component = node(directories[folder], "Component", Id=cid, Guid=str(uuid.uuid5(UPGRADE, rel)), Win64="yes")
            file = node(component, "File", Id=ident("F", rel), Name=rel.split("/")[-1], Source=str(source))
            node(component, "RegistryValue", Root="HKCU", Key=r"Software\Wenwen\Installer\Files",
                 Name=cid, Type="integer", Value="1", KeyPath="yes")
            if rel == "LittleTreehole.exe":
                node(file, "Shortcut", Id="StartWenwen", Directory="ProgramMenuFolder",
                     Name="问问", WorkingDirectory="INSTALLDIR", Icon="Wenwen.ico", Advertise="no")
            node(feature, "ComponentRef", Id=cid)

        # RemoveFolder only removes empty directories. Profile data is outside this tree.
        cleanup = node(directories[""], "Component", Id="DirectoryCleanup",
                       Guid=str(uuid.uuid5(UPGRADE, "directory-cleanup")), Win64="yes")
        node(cleanup, "RegistryValue", Root="HKCU", Key=r"Software\Wenwen\Installer",
             Name="Directories", Type="integer", Value="1", KeyPath="yes")
        for directory in [*directories.values(), programs]:
            directory_id = directory.get("Id")
            node(cleanup, "RemoveFolder", Id="R" + directory_id, Directory=directory_id, On="uninstall")
        node(feature, "ComponentRef", Id="DirectoryCleanup")

        xml = work / "wenwen.wxs"
        ET.ElementTree(doc).write(xml, encoding="utf-8", xml_declaration=True)
        obj = work / "wenwen.wixobj"
        msi = work / "wenwen.msi"
        env = dict(os.environ, TEMP=temp, TMP=temp)
        subprocess.run([wix / "candle.exe", "-nologo", "-arch", "x64", "-out", obj, xml], env=env, check=True)
        subprocess.run([wix / "light.exe", "-nologo", "-spdb", "-out", msi, obj], env=env, check=True)
        # Signing is optional for local candidates. The private key stays in the certificate store.
        cert = os.environ.get("WENWEN_SIGN_SHA1")
        if cert:
            subprocess.run(["signtool", "sign", "/sha1", cert, "/fd", "SHA256", "/tr",
                            os.environ["WENWEN_TIMESTAMP_URL"], "/td", "SHA256", msi], check=True)
            subprocess.run(["signtool", "verify", "/pa", msi], check=True)
        dest = out / f"问问-v{version}-Windows-x64.msi"
        os.replace(msi, dest)
        print(f"MSI: {dest} ({len(files)} files)")


if __name__ == "__main__":
    build()
