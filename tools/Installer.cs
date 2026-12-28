// Self-contained first-party local update installer. No network, no profile or registry access.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

[assembly: AssemblyTitle("YAVIBE Update")]
[assembly: AssemblyProduct("YAVIBE")]
[assembly: AssemblyVersion("2.0.3.0")]
[assembly: AssemblyFileVersion("2.0.3.0")]

internal static class Installer
{
    private const long MaxArchive = 256L * 1024 * 1024;
    private const long MaxLiterals = 64L * 1024 * 1024;
    private const int MaxOps = 500000;
    private const int MaxLiteral = 4 * 1024 * 1024;
    private static readonly byte[] Magic = Encoding.ASCII.GetBytes("YVDEL203");

    private sealed class Op
    {
        public long Offset;
        public int Length;
        public byte[] Data;
    }
    private sealed class Variant
    {
        public string OldHash, NewHash;
        public long OldSize, NewSize;
        public List<Op> Ops = new List<Op>();
    }
    private sealed class SetupException : Exception
    {
        public readonly int ExitCode;
        public SetupException(int exitCode, string message) : base(message) { ExitCode = exitCode; }
    }

    private static void Require(bool ok)
    {
        if (!ok) throw new SetupException(22, "Invalid or unsupported update manifest.");
    }
    private static string Hex(byte[] data)
    {
        return BitConverter.ToString(data).Replace("-", "").ToLowerInvariant();
    }
    private static byte[] ReadExact(BinaryReader input, int length)
    {
        byte[] value = input.ReadBytes(length);
        Require(value.Length == length);
        return value;
    }
    private static List<Variant> ReadManifest()
    {
        var variants = new List<Variant>();
        var olds = new HashSet<string>(StringComparer.Ordinal);
        long liters = 0;
        long totalOps = 0;
        using (Stream resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("delta.gz"))
        {
            Require(resource != null);
            using (var gzip = new GZipStream(resource, CompressionMode.Decompress, false))
            using (var input = new BinaryReader(gzip, Encoding.UTF8))
            {
                Require(Hex(ReadExact(input, 8)) == Hex(Magic));
                uint count = input.ReadUInt32();
                Require(count > 0 && count <= 16);
                for (uint i = 0; i < count; i++)
                {
                    var v = new Variant();
                    v.OldHash = Hex(ReadExact(input, 32));
                    v.NewHash = Hex(ReadExact(input, 32));
                    Require(v.OldHash != v.NewHash && olds.Add(v.OldHash));
                    v.OldSize = input.ReadInt64();
                    v.NewSize = input.ReadInt64();
                    Require(v.OldSize > 0 && v.OldSize <= MaxArchive && v.NewSize > 0 && v.NewSize <= MaxArchive);
                    uint n = input.ReadUInt32();
                    totalOps += n;
                    Require(n > 0 && totalOps <= MaxOps);
                    long output = 0;
                    for (uint j = 0; j < n; j++)
                    {
                        var op = new Op();
                        byte type = input.ReadByte();
                        if (type == 0)
                        {
                            op.Offset = input.ReadInt64();
                            op.Length = input.ReadInt32();
                            Require(op.Offset >= 0 && op.Length > 0 && op.Offset <= v.OldSize - op.Length);
                        }
                        else if (type == 1)
                        {
                            op.Length = input.ReadInt32();
                            Require(op.Length > 0 && op.Length <= MaxLiteral);
                            liters += op.Length;
                            Require(liters <= MaxLiterals);
                            op.Data = ReadExact(input, op.Length);
                        }
                        else Require(false);
                        output += op.Length;
                        Require(output <= v.NewSize);
                        v.Ops.Add(op);
                    }
                    Require(output == v.NewSize);
                    variants.Add(v);
                }
                Require(input.BaseStream.ReadByte() == -1);
            }
        }
        foreach (Variant v in variants) Require(!olds.Contains(v.NewHash));
        return variants;
    }
    private static string Digest(Stream stream)
    {
        stream.Position = 0;
        using (SHA256 hash = SHA256.Create()) return Hex(hash.ComputeHash(stream));
    }
    private static string HashPath(string path)
    {
        using (var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read)) return Digest(stream);
    }
    private static string FullDirectory(string value)
    {
        if (String.IsNullOrWhiteSpace(value) || value.Length < 4 || !Char.IsLetter(value[0])
            || value[1] != ':' || (value[2] != '\\' && value[2] != '/') || value.IndexOf(':', 2) >= 0
            || !Path.IsPathRooted(value)
            || value.StartsWith(@"\\", StringComparison.Ordinal))
            throw new SetupException(20, "Expected an absolute local installation directory.");
        string full = Path.GetFullPath(value).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        if (full.Length <= 3 || !Directory.Exists(full))
            throw new SetupException(20, "Installation directory was not found.");
        return full;
    }
    // Never follow symlinks, junctions or mount redirections in the target or its ancestors.
    private static void CheckPath(string path, bool directory)
    {
        if (directory ? !Directory.Exists(path) : !File.Exists(path))
            throw new SetupException(20, "Required YAVIBE file or directory is missing.");
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new SetupException(20, "Redirected installation paths are unsupported.");
        string current = directory ? path : Path.GetDirectoryName(path);
        for (var info = new DirectoryInfo(current); info != null; info = info.Parent)
            if ((info.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new SetupException(20, "Redirected installation paths are unsupported.");
    }
    private static string TargetRoot(string[] args, out bool silent)
    {
        silent = false;
        string root = null;
        foreach (string arg in args)
        {
            if (String.Equals(arg, "/S", StringComparison.OrdinalIgnoreCase)) silent = true;
            else if (arg.StartsWith("/DIR=", StringComparison.OrdinalIgnoreCase) && root == null)
                root = arg.Substring(5).Trim('"');
            else throw new SetupException(20, "Unsupported setup option.");
        }
        if (root == null)
            root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                "Programs", "YandexMusicMod");
        return FullDirectory(root);
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint desired, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageName(IntPtr handle, int flags, StringBuilder name, ref int length);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);
    private static bool IsTargetRunning(string executable)
    {
        Process[] processes = Process.GetProcessesByName("YAVIBE");
        try
        {
            foreach (Process p in processes)
            {
                // Only query the executable path. MainModule and HasExited can require stronger process rights.
                IntPtr handle = OpenProcess(0x1000, false, p.Id); // PROCESS_QUERY_LIMITED_INFORMATION
                if (handle == IntPtr.Zero)
                {
                    if (Marshal.GetLastWin32Error() == 87) continue; // process already exited
                    return true; // Fail closed if we cannot identify a process.
                }
                try
                {
                    int length = 32768;
                    var name = new StringBuilder(length);
                    if (!QueryFullProcessImageName(handle, 0, name, ref length))
                    {
                        if (Marshal.GetLastWin32Error() == 87) continue;
                        return true;
                    }
                    if (String.Equals(Path.GetFullPath(name.ToString()), executable, StringComparison.OrdinalIgnoreCase))
                        return true;
                }
                finally { CloseHandle(handle); }
            }
            return false;
        }
        finally { foreach (Process p in processes) p.Dispose(); }
    }
    private static void WaitForExit(string executable)
    {
        var watch = Stopwatch.StartNew();
        while (IsTargetRunning(executable))
        {
            if (watch.ElapsedMilliseconds >= 45000)
                throw new SetupException(21, "Close YAVIBE normally, then retry the update. No files were replaced.");
            Thread.Sleep(200);
        }
    }
    private static void ValidateKnownTarget(string root, string executable, string resources, string target)
    {
        CheckPath(root, true);
        CheckPath(executable, false);
        CheckPath(resources, true);
        CheckPath(target, false);
    }
    private static bool IsAlreadyNew(FileInfo file, string old, List<Variant> variants)
    {
        foreach (Variant v in variants)
            if (old == v.NewHash && file.Length == v.NewSize) return true;
        return false;
    }
    private static Variant Match(FileInfo file, string old, List<Variant> variants)
    {
        foreach (Variant v in variants)
            if (old == v.OldHash && file.Length == v.OldSize) return v;
        throw new SetupException(20, "Installed version is not supported by this update. No files were changed.");
    }
    private static int Install(string root, List<Variant> variants)
    {
        string exe = Path.Combine(root, "YAVIBE.exe");
        string resources = Path.Combine(root, "resources");
        string target = Path.Combine(resources, "app.asar");
        ValidateKnownTarget(root, exe, resources, target);
        // A named mutex prevents two instances of this updater competing for the same file.
        string mutexName;
        using (SHA256 sha = SHA256.Create())
            mutexName = "Local\\YAVIBE-Setup-2.0.3-" + Hex(sha.ComputeHash(Encoding.UTF8.GetBytes(target.ToUpperInvariant())));
        using (var mutex = new Mutex(false, mutexName))
        {
            bool held = false;
            try
            {
                try { held = mutex.WaitOne(0); } catch (AbandonedMutexException) { held = true; }
                if (!held) throw new SetupException(21, "Another YAVIBE update is running.");
                string old = HashPath(target);
                var file = new FileInfo(target);
                if (IsAlreadyNew(file, old, variants)) { Log("Already updated; no files changed."); return 0; }
                Match(file, old, variants);
                WaitForExit(exe);
                ValidateKnownTarget(root, exe, resources, target);
                // Use a new unique file in the same directory so File.Replace is atomic.
                string nonce = Guid.NewGuid().ToString("N");
                string stage = Path.Combine(resources, "app.asar.2.0.3." + nonce + ".tmp");
                string backup = Path.Combine(resources, "app.asar.before-2.0.3." + nonce + ".bak");
                bool stageCreated = false;
                try
                {
                    Variant v;
                    using (var input = new FileStream(target, FileMode.Open, FileAccess.Read, FileShare.Read))
                    {
                        old = Digest(input);
                        if (IsAlreadyNew(new FileInfo(target), old, variants)) { Log("Already updated; no files changed."); return 0; }
                        v = Match(new FileInfo(target), old, variants);
                        using (var output = new FileStream(stage, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                        {
                            stageCreated = true;
                            byte[] buffer = new byte[128 * 1024];
                            foreach (Op op in v.Ops)
                            {
                                if (op.Data != null) output.Write(op.Data, 0, op.Length);
                                else
                                {
                                    input.Position = op.Offset;
                                    int remaining = op.Length;
                                    while (remaining != 0)
                                    {
                                        int got = input.Read(buffer, 0, Math.Min(remaining, buffer.Length));
                                        if (got == 0) throw new SetupException(23, "Source changed while preparing update.");
                                        output.Write(buffer, 0, got);
                                        remaining -= got;
                                    }
                                }
                            }
                            output.Flush(true);
                        }
                    }
                    CheckPath(stage, false);
                    if (new FileInfo(stage).Length != v.NewSize || HashPath(stage) != v.NewHash)
                        throw new SetupException(23, "Prepared update did not match its expected checksum.");
                    if (IsTargetRunning(exe))
                        throw new SetupException(21, "YAVIBE was reopened; close it and retry.");
                    ValidateKnownTarget(root, exe, resources, target);
                    if (HashPath(target) != v.OldHash || File.Exists(backup))
                        throw new SetupException(23, "Installed file changed before the replacement.");
                    File.Replace(stage, target, backup, false);
                    stageCreated = false;
                    if (HashPath(target) != v.NewHash || HashPath(backup) != v.OldHash)
                        throw new SetupException(23, "Post-update verification failed. The original backup is retained.");
                    Log("Update installed. Original backup retained beside the application archive.");
                    return 0;
                }
                finally
                {
                    if (stageCreated)
                    {
                        try { File.Delete(stage); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                    }
                }
            }
            finally { if (held) mutex.ReleaseMutex(); }
        }
    }
    // Diagnostic messages are fixed strings, without local paths or other personal data.
    private static void Log(string message)
    {
        Console.Error.WriteLine(message);
        try
        {
            string log = Path.Combine(Path.GetTempPath(), "YAVIBE-Setup-2.0.3-" + Process.GetCurrentProcess().Id + ".log");
            File.AppendAllText(log, DateTime.UtcNow.ToString("o") + " " + message + Environment.NewLine, Encoding.UTF8);
        }
        catch (Exception) { /* Diagnostics must never turn a successful update into a failure. */ }
    }
    private static int Main(string[] args)
    {
        try
        {
            bool silent;
            string root = TargetRoot(args, out silent);
            List<Variant> variants = ReadManifest();
            return Install(root, variants);
        }
        catch (SetupException e) { Log(e.Message); return e.ExitCode; }
        catch (EndOfStreamException) { Log("Incomplete update manifest."); return 22; }
        catch (InvalidDataException) { Log("Invalid compressed update manifest."); return 22; }
        catch (IOException) { Log("File access or update preparation failed. No further changes made."); return 23; }
        catch (UnauthorizedAccessException) { Log("Insufficient access to the selected installation."); return 23; }
        catch (System.ComponentModel.Win32Exception error) { Log("Windows operation failed (" + error.NativeErrorCode.ToString() + ", " + (error.TargetSite == null ? "unknown" : error.TargetSite.Name) + "). No further changes made."); return 23; }
        catch (Exception error) { Log("Unexpected updater failure (" + error.GetType().Name + ", " + error.HResult.ToString("X8") + "). Check the retained original before retrying."); return 24; }
    }
}
