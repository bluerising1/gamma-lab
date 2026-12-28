using System;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Windows.Forms;
using Microsoft.Win32;

class Setup {
    static string home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Gamma Lab");
    static string app = Path.Combine(home, "GammaLab.exe");
    static string menu = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
    static string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);

    static void Shortcut(string directory, string name, string args) {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link = shell.CreateShortcut(Path.Combine(directory,name+".lnk"));
        link.TargetPath = app;
        link.Arguments = args;
        link.WorkingDirectory = home;
        link.Save();
    }

    [STAThread]
    static void Main(string[] args) {
        try {
            Directory.CreateDirectory(Path.GetDirectoryName(home));
            string stage = home + ".stage-" + Guid.NewGuid().ToString();
            using (var stream = typeof(Setup).Assembly.GetManifestResourceStream("payload"))
            using (var zip = new ZipArchive(stream)) {
                zip.ExtractToDirectory(stage);
            }
            if (Array.IndexOf(args,"--verify") >= 0) {
                if (!File.Exists(Path.Combine(stage,"GammaLab.exe"))) Environment.Exit(1);
                Directory.Delete(stage,true);
                return;
            }
            if (Directory.Exists(home) && !File.Exists(app) && Directory.GetFileSystemEntries(home).Length > 0)
                throw new Exception("Gamma Lab installation folder contains unrelated files.");
            if (File.Exists(app)) {
                Process previous = null;
                if (args.Length == 2 && args[0] == "--update") {
                    previous = Process.GetProcessById(int.Parse(args[1]));
                    if (!String.Equals(previous.MainModule.FileName, app, StringComparison.OrdinalIgnoreCase))
                        throw new Exception("Unexpected running application.");
                }
                Process.Start(app,"--stop").WaitForExit();
                if (previous != null && !previous.WaitForExit(30000))
                    throw new Exception("Close Gamma Lab and try again.");
            }
            string backup = home + ".backup-" + Guid.NewGuid().ToString();
            if (Directory.Exists(home)) Directory.Move(home,backup);
            try {
                Directory.Move(stage,home);
            } catch {
                if (Directory.Exists(backup)) Directory.Move(backup,home);
                throw;
            }
            Shortcut(desktop,"Gamma Lab","");
            Shortcut(menu,"Gamma Lab","");
            Shortcut(menu,"Stop Gamma Lab","--stop");
            Process.Start(new ProcessStartInfo(app) { WorkingDirectory = home });
        } catch(Exception ex) {
            MessageBox.Show(ex.Message,"Gamma Lab installation failed");
            Environment.ExitCode=1;
        }
    }
}
