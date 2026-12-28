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
            string stage = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString());
            using (var stream = typeof(Setup).Assembly.GetManifestResourceStream("payload"))
            using (var zip = new ZipArchive(stream)) {
                zip.ExtractToDirectory(stage);
            }
            if (Array.IndexOf(args,"--verify") >= 0) {
                if (!File.Exists(Path.Combine(stage,"GammaLab.exe"))) Environment.Exit(1);
                Directory.Delete(stage,true);
                return;
            }
            Directory.CreateDirectory(home);
            if (File.Exists(app)) Process.Start(app,"--stop").WaitForExit();
            foreach (string file in Directory.GetFiles(stage,"*",SearchOption.AllDirectories)) {
                string dest = Path.Combine(home,file.Substring(stage.Length+1));
                Directory.CreateDirectory(Path.GetDirectoryName(dest));
                File.Copy(file,dest,true);
            }
            Directory.Delete(stage,true);
            Shortcut(desktop,"Gamma Lab","");
            Shortcut(menu,"Gamma Lab","");
            Shortcut(menu,"Stop Gamma Lab","--stop");
            Process.Start(app);
        } catch(Exception ex) {
            MessageBox.Show(ex.Message,"Gamma Lab installation failed");
            Environment.ExitCode=1;
        }
    }
}
