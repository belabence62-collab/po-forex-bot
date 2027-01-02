// FiveM ruhatervező, Windows-változat.
// Helyi (csak 127.0.0.1) kiszolgáló + Edge/Chrome ablak. A szerkesztő ugyanaz, mint a böngészős változatban,
// de ez a program a kész ruhát közvetlenül a FiveM szerver mappájába tudja telepíteni.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

static class Program
{
    const string Jel = "A FiveM ruhatervezővel készült";
    const int ElsoPort = 47821;
    static readonly string Adat = Environment.GetEnvironmentVariable("RUHATERVEZO_ADAT")
        ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "FiveMRuhatervezo");
    static readonly object Zar = new object();
    static string kulcs, html, szerver = "";
    static int port;
    static List<string> ruhak = new List<string>();

    class Hiba : Exception { public Hiba(string s) : base(s) { } }

    [STAThread]
    static void Main(string[] args)
    {
        Directory.CreateDirectory(Adat);
        string portFajl = Path.Combine(Adat, "port.txt");
        bool elso;
        using (new Mutex(true, "FiveMRuhatervezo", out elso))
        {
            if (!elso && File.Exists(portFajl)) { Ablak("http://127.0.0.1:" + File.ReadAllText(portFajl).Trim() + "/"); return; }
            try { Inditas(args, portFajl); }
            catch (Exception e) { MessageBox.Show("A program nem tudott elindulni:\n" + e.Message, "FiveM ruhatervező"); }
        }
    }

    static void Inditas(string[] args, string portFajl)
    {
        var b = new byte[24];
        using (var r = RandomNumberGenerator.Create()) r.GetBytes(b);
        kulcs = BitConverter.ToString(b).Replace("-", "");
        using (var s = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("ruhatervezo.html"), Encoding.UTF8))
            html = s.ReadToEnd().Replace("<script type=\"text/plain\" id=\"lua\">", "<script>window.PC='" + kulcs + "'</script><script type=\"text/plain\" id=\"lua\">");
        string mentett = Path.Combine(Adat, "szerver.txt");
        if (File.Exists(mentett)) { szerver = File.ReadAllText(mentett).Trim(); if (!Jo(szerver)) szerver = ""; }

        // Lehetőleg mindig ugyanaz a port, mert a böngésző ehhez köti az automatikus mentést.
        TcpListener t = null;
        for (port = ElsoPort; port < ElsoPort + 20; port++)
            try { t = new TcpListener(IPAddress.Loopback, port); t.Start(); break; } catch (SocketException) { t = null; }
        if (t == null) throw new Hiba("nincs szabad port.");
        File.WriteAllText(portFajl, port.ToString());
        var szal = new Thread(() => { while (true) { var c = t.AcceptTcpClient(); ThreadPool.QueueUserWorkItem(_ => { using (c) try { Kiszolgal(c); } catch (IOException) { } catch (SocketException) { } }); } });
        szal.IsBackground = true; szal.Start();

        if (args.Contains("--ablak-nelkul")) { Thread.Sleep(Timeout.Infinite); return; }
        var p = Ablak("http://127.0.0.1:" + port + "/");
        var ido = Stopwatch.StartNew();
        if (p != null) p.WaitForExit();
        // Ha a böngésző azonnal visszatért, máshol fut az ablak: ilyenkor ez az üzenet tartja életben a programot.
        if (p == null || ido.Elapsed.TotalSeconds < 5)
            MessageBox.Show("A ruhatervező a böngészőben nyílt meg.\n\nHagyd nyitva ezt az ablakot, amíg dolgozol. Az OK gomb leállítja a programot.", "FiveM ruhatervező");
    }

    static Process Ablak(string url)
    {
        var helyek = new[] { Environment.GetEnvironmentVariable("ProgramFiles(x86)"), Environment.GetEnvironmentVariable("ProgramFiles"), Environment.GetEnvironmentVariable("LocalAppData") };
        foreach (var exe in new[] { @"Microsoft\Edge\Application\msedge.exe", @"Google\Chrome\Application\chrome.exe" })
            foreach (var h in helyek.Where(h => !string.IsNullOrEmpty(h)))
            {
                var f = Path.Combine(h, exe);
                if (File.Exists(f)) return Process.Start(new ProcessStartInfo(f, "--app=" + url + " --no-first-run --no-default-browser-check --window-size=1400,900 --user-data-dir=\"" + Path.Combine(Adat, "bongeszo") + "\"") { UseShellExecute = false });
            }
        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        return null;
    }

    // --- HTTP ---
    static void Kiszolgal(TcpClient c)
    {
        c.ReceiveTimeout = 30000;
        var s = new BufferedStream(c.GetStream(), 65536);
        var fej = new List<byte>();
        while (fej.Count < 32768)
        {
            int b = s.ReadByte(); if (b < 0) return; fej.Add((byte)b);
            int n = fej.Count; if (n > 3 && fej[n - 1] == 10 && fej[n - 2] == 13 && fej[n - 3] == 10 && fej[n - 4] == 13) break;
        }
        var sorok = Encoding.ASCII.GetString(fej.ToArray()).Split(new[] { "\r\n" }, StringSplitOptions.None);
        var elso = sorok[0].Split(' '); if (elso.Length < 2) return;
        var h = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var l in sorok.Skip(1)) { int i = l.IndexOf(':'); if (i > 0) h[l.Substring(0, i)] = l.Substring(i + 1).Trim(); }
        string host, k, hossz;
        // Idegen weboldal nem érheti el: a Host fejlécnek és a véletlen kulcsnak is egyeznie kell.
        if (!h.TryGetValue("Host", out host) || host != "127.0.0.1:" + port) { Valasz(s, 403, "text/plain", new byte[0]); return; }
        if (elso[0] == "GET" && elso[1] == "/") { Valasz(s, 200, "text/html; charset=utf-8", Encoding.UTF8.GetBytes(html)); return; }
        if (elso[0] != "POST" || !h.TryGetValue("X-Kulcs", out k) || k != kulcs) { Valasz(s, 404, "text/plain", new byte[0]); return; }
        int len = 0; if (h.TryGetValue("Content-Length", out hossz)) int.TryParse(hossz, out len);
        if (len < 0 || len > 1 << 30) { Valasz(s, 413, "text/plain", new byte[0]); return; }
        var test = new byte[len]; for (int o = 0; o < len;) { int n = s.Read(test, o, len - o); if (n <= 0) return; o += n; }
        try
        {
            var ki = new byte[0];
            lock (Zar)
            {
                var u = elso[1].Split('?'); var q = u.Length > 1 ? Uri.UnescapeDataString(u[1]) : "";
                switch (u[0])
                {
                    case "/allapot": ki = Encoding.UTF8.GetBytes(szerver); break;
                    case "/tallozas": ki = Encoding.UTF8.GetBytes(Beallit(Tallozas())); break;
                    case "/mappa": ki = Encoding.UTF8.GetBytes(Beallit(Encoding.UTF8.GetString(test))); break;
                    case "/telepites": ki = Encoding.UTF8.GetBytes(Telepit(q, test)); break;
                    case "/ruhak": ki = Encoding.UTF8.GetBytes(string.Join("\n", Ruhak())); break;
                    case "/ruha": int i; if (!int.TryParse(q, out i) || i < 0 || i >= ruhak.Count) throw new Hiba("Nincs ilyen ruha."); ki = File.ReadAllBytes(ruhak[i]); break;
                    default: throw new Hiba("Ismeretlen kérés.");
                }
            }
            Valasz(s, 200, "application/octet-stream", ki);
        }
        catch (UnauthorizedAccessException) { Valasz(s, 400, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Nincs írási jog a mappához. Indítsd a programot rendszergazdaként.")); }
        catch (Exception e) { Valasz(s, 400, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes(e.Message)); }
    }
    static void Valasz(Stream s, int kod, string tipus, byte[] d)
    {
        var f = Encoding.ASCII.GetBytes("HTTP/1.1 " + kod + " X\r\nContent-Type: " + tipus + "\r\nContent-Length: " + d.Length + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nConnection: close\r\n\r\n");
        s.Write(f, 0, f.Length); s.Write(d, 0, d.Length); s.Flush();
    }

    // --- szerver mappája ---
    static bool Jo(string m) { return !string.IsNullOrEmpty(m) && Directory.Exists(Path.Combine(m, "resources")); }
    static string Beallit(string m)
    {
        m = (m ?? "").Trim().Trim('"');
        if (m == "") return szerver;
        if (!Path.IsPathRooted(m)) throw new Hiba("Teljes elérési utat adj meg, például C:\\FiveM\\server-data");
        if (!Jo(m))
        {
            // Gyakori eset: a resources mappát vagy a szülőmappát választják ki.
            var szulo = Path.GetDirectoryName(m.TrimEnd('\\', '/'));
            var al = Directory.Exists(m) ? Directory.GetDirectories(m).Where(Jo).ToArray() : new string[0];
            if (string.Equals(Path.GetFileName(m.TrimEnd('\\', '/')), "resources", StringComparison.OrdinalIgnoreCase) && Jo(szulo)) m = szulo;
            else if (al.Length == 1) m = al[0];
            else throw new Hiba("Ebben a mappában nincs resources mappa. Azt válaszd, amelyikben a server.cfg és a resources van.");
        }
        szerver = m; File.WriteAllText(Path.Combine(Adat, "szerver.txt"), m);
        return m;
    }
    static string Tallozas()
    {
        string ki = ""; Exception hiba = null;
        var t = new Thread(() =>
        {
            try
            {
                using (var gazda = new Form { TopMost = true, ShowInTaskbar = false, Opacity = 0, StartPosition = FormStartPosition.CenterScreen })
                using (var d = new FolderBrowserDialog { Description = "Válaszd ki a FiveM szervered mappáját (ahol a server.cfg és a resources van)", ShowNewFolderButton = false, SelectedPath = szerver })
                { gazda.Show(); gazda.Activate(); if (d.ShowDialog(gazda) == DialogResult.OK) ki = d.SelectedPath; }
            }
            catch (Exception e) { hiba = e; }
        });
        t.SetApartmentState(ApartmentState.STA); t.Start(); t.Join();
        if (hiba != null) throw new Hiba("A tallózó nem nyílt meg. Írd be az elérési utat kézzel.");
        return ki;
    }

    static string Telepit(string nev, byte[] zip)
    {
        if (!Jo(szerver)) throw new Hiba("Előbb válaszd ki a szerver mappáját.");
        if (!Regex.IsMatch(nev, "^[a-z0-9][a-z0-9_-]{0,39}$")) throw new Hiba("Hibás resource név.");
        string res = Path.Combine(szerver, "resources"), cel = Path.Combine(res, nev), uj = Path.Combine(res, nev + ".uj"), regiDir = null;
        // Idegen resource-ot soha nem ír felül.
        if (Directory.Exists(cel))
        {
            var man = Path.Combine(cel, "fxmanifest.lua");
            if (!File.Exists(man) || !File.ReadAllText(man).Contains(Jel)) throw new Hiba("Már van egy másik „" + nev + "” nevű resource. Adj másik nevet.");
        }
        if (Directory.Exists(uj)) Directory.Delete(uj, true);
        int db = 0;
        try
        {
            string gyoker = Path.GetFullPath(uj) + Path.DirectorySeparatorChar;
            using (var a = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read))
                foreach (var e in a.Entries)
                {
                    if (!e.FullName.StartsWith(nev + "/") || e.FullName.EndsWith("/")) continue;
                    var f = Path.GetFullPath(Path.Combine(uj, e.FullName.Substring(nev.Length + 1)));
                    if (!f.StartsWith(gyoker)) throw new Hiba("Hibás csomag.");
                    Directory.CreateDirectory(Path.GetDirectoryName(f));
                    using (var be = e.Open()) using (var ki = File.Create(f)) be.CopyTo(ki);
                    if (f.EndsWith(".ytd")) db++;
                }
            if (!File.Exists(Path.Combine(uj, "fxmanifest.lua"))) throw new Hiba("Hibás csomag.");
            if (Directory.Exists(cel))
            {
                // A kikapcsolt parancsok kikapcsolva maradnak, a régi változat biztonsági mentésbe kerül.
                string rc = Path.Combine(cel, "client.lua"), uc = Path.Combine(uj, "client.lua");
                if (File.Exists(rc) && Regex.IsMatch(File.ReadAllText(rc), @"(?m)^local PARANCSOK = false"))
                    File.WriteAllText(uc, File.ReadAllText(uc).Replace("local PARANCSOK = true", "local PARANCSOK = false"), new UTF8Encoding(false));
                regiDir = Path.Combine(Adat, "mentesek", nev + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss-fff"));
                Masol(cel, regiDir);
                Directory.Delete(cel, true);
            }
            Directory.Move(uj, cel);
        }
        catch
        {
            if (Directory.Exists(uj)) try { Directory.Delete(uj, true); } catch { }
            if (regiDir != null && Directory.Exists(regiDir)) try { Masol(regiDir, cel); } catch { }
            throw;
        }
        string cfg = Path.Combine(szerver, "server.cfg");
        string uzenet = db > 0 ? db + " ruha telepítve: " + cel + "\n" : "Telepítve: " + cel + "\n";
        if (!File.Exists(cfg)) return uzenet + "A server.cfg nincs ebben a mappában, ezért ezt kézzel írd bele: ensure " + nev;
        var regi = File.ReadAllBytes(cfg);
        if (Regex.IsMatch(Encoding.UTF8.GetString(regi), @"(?mi)^\s*(ensure|start)\s+""?" + Regex.Escape(nev) + @"""?\s*(#.*)?\r?$")) return uzenet + "A server.cfg-ben már szerepel. A szerver konzoljába írd be: refresh, majd ensure " + nev;
        var bak = cfg + ".ruhatervezo.bak"; if (!File.Exists(bak)) File.Copy(cfg, bak);
        using (var f = new FileStream(cfg, FileMode.Append, FileAccess.Write))
        {
            var sor = Encoding.ASCII.GetBytes((regi.Length > 0 && regi[regi.Length - 1] != 10 ? "\r\n" : "") + "ensure " + nev + "\r\n");
            f.Write(sor, 0, sor.Length);
        }
        return uzenet + "A server.cfg végére bekerült: ensure " + nev + "\nIndítsd újra a szervert.";
    }
    static void Masol(string a, string b)
    {
        Directory.CreateDirectory(b);
        foreach (var f in Directory.GetFiles(a)) File.Copy(f, Path.Combine(b, Path.GetFileName(f)), true);
        foreach (var d in Directory.GetDirectories(a)) Masol(d, Path.Combine(b, Path.GetFileName(d)));
    }

    static IEnumerable<string> Ruhak()
    {
        if (!Jo(szerver)) throw new Hiba("Előbb válaszd ki a szerver mappáját.");
        ruhak = new List<string>(); string res = Path.Combine(szerver, "resources");
        var sor = new Stack<string>(); sor.Push(res);
        while (sor.Count > 0 && ruhak.Count < 20000)
        {
            var d = sor.Pop();
            try
            {
                foreach (var f in Directory.GetFiles(d, "*.ytd")) if (Path.GetFileName(f).IndexOf("_diff_", StringComparison.OrdinalIgnoreCase) >= 0) ruhak.Add(f);
                foreach (var x in Directory.GetDirectories(d)) if ((File.GetAttributes(x) & FileAttributes.ReparsePoint) == 0) sor.Push(x);
            }
            catch (UnauthorizedAccessException) { }
        }
        ruhak.Sort(StringComparer.OrdinalIgnoreCase);
        return ruhak.Select(f => f.Substring(res.Length + 1).Replace('\\', '/')).ToList();
    }
}
