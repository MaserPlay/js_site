param([switch]$VerifyOnly)

# Windows owner of one isolated browser run. No project or normal browser is modified.
$ErrorActionPreference = 'Stop'
$spec = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CITY_TEST_BROWSER_SPEC)) | ConvertFrom-Json
$env:CITY_TEST_BROWSER_SPEC = $null
$owner = [Diagnostics.Process]::GetProcessById([int]$spec.owner)
if ($owner.HasExited) { exit 1 }

$arguments = @($spec.arguments)
$profile = $null
for ($i = 0; $i -lt $arguments.Count; $i++) {
    if ($arguments[$i] -like '--user-data-dir=*') { $profile = $arguments[$i].Substring(16) }
    if ($arguments[$i] -eq '-profile' -and $i + 1 -lt $arguments.Count) { $profile = $arguments[$i + 1] }
}
if (!$profile -or !($arguments -match '^--?headless(?:=|$)') -or
    [IO.Path]::GetFileName($spec.executable) -notin 'msedge.exe','firefox.exe') {
    throw 'Expected a headless test browser with an explicit temporary profile.'
}
$temp = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') + '\'
$profile = [IO.Path]::GetFullPath($profile)
if (!$profile.StartsWith($temp, [StringComparison]::OrdinalIgnoreCase) -or
    ($profile.Substring($temp.Length) -notmatch '^city-(?:browser|firefox|guard)-profile-[a-zA-Z0-9-]+$') -or
    !(Test-Path -LiteralPath $profile -PathType Container) -or
    ((Get-Item -LiteralPath $profile).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Refusing to open a non-isolated test browser profile.'
}

if ($VerifyOnly) {
    $name = [IO.Path]::GetFileName($spec.executable)
    $exact = [regex]::Escape($profile) + '(?=$|\s|")'
    for ($i = 0; $i -lt 9; $i++) {
        $matchesProfile = @(
            Get-CimInstance Win32_Process -Filter "Name='$name'" |
            Where-Object { $_.CommandLine -match $exact }
        )
        if (!$matchesProfile.Count) { exit 0 }
        if ($i -ge 5) { # The job should already have exited; only touch this unique test profile.
            foreach ($match in $matchesProfile) {
                $process = Get-Process -Id $match.ProcessId -ErrorAction SilentlyContinue
                if ($process -and [math]::Abs(($process.StartTime - $match.CreationDate).TotalSeconds) -lt 1) {
                    Stop-Process -InputObject $process -ErrorAction SilentlyContinue
                }
            }
        }
        Start-Sleep -Milliseconds 250
    }
    throw 'The test browser profile still has running processes.'
}

# Named mutexes make the cap shared across separate runners, without stale lock files.
$slot = $null
for ($i = 1; $i -le 14; $i++) {
    $candidate = [Threading.Mutex]::new($false, "Local\CityPortfolio.TestBrowser.v1.$i")
    try { $acquired = $candidate.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $acquired = $true }
    if ($acquired) { $slot = $candidate; break }
    $candidate.Dispose()
}
if (!$slot) {
    [Console]::Error.WriteLine('City tests: 14 browser slots are occupied; no browser was launched.')
    exit 75
}

# This short-lived worker is the sole owner of the handle. Windows stops its whole
# browser tree when the worker exits, including when Node force-stops the worker.
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class CityTestBrowserJob {
    [StructLayout(LayoutKind.Sequential)] struct Basic {
        public long PerProcess, PerJob;
        public uint Flags;
        public UIntPtr MinWS, MaxWS;
        public uint ActiveLimit;
        public UIntPtr Affinity;
        public uint Priority, Scheduling;
    }
    [StructLayout(LayoutKind.Sequential)] struct IO {
        public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
    }
    [StructLayout(LayoutKind.Sequential)] struct Extended {
        public Basic Basic;
        public IO IO;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern IntPtr CreateJobObject(IntPtr attrs, IntPtr name);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr h, int kind, ref Extended data, uint length);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);

    public static void Register() {
        var job = CreateJobObject(IntPtr.Zero, IntPtr.Zero);
        if (job == IntPtr.Zero) throw new Win32Exception();
        var limits = new Extended();
        limits.Basic.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        using (var self = Process.GetCurrentProcess()) {
            if (SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf<Extended>())
                && AssignProcessToJobObject(job, self.Handle)) return;
        }
        var error = Marshal.GetLastWin32Error();
        CloseHandle(job);
        throw new Win32Exception(error, "Unable to sandbox the test browser lifetime; not launching it.");
    }
}
'@
[CityTestBrowserJob]::Register()
if ($owner.HasExited) { exit 1 }

$info = [Diagnostics.ProcessStartInfo]::new([string]$spec.executable)
$info.UseShellExecute = $false
$info.CreateNoWindow = $true
$info.RedirectStandardOutput = $true
$info.RedirectStandardError = $true
foreach ($arg in $arguments) { $info.ArgumentList.Add([string]$arg) }
$deadline = [Diagnostics.Stopwatch]::StartNew()
$browser = [Diagnostics.Process]::Start($info)
$out = $browser.StandardOutput.BaseStream.CopyToAsync([Console]::OpenStandardOutput())
$err = $browser.StandardError.BaseStream.CopyToAsync([Console]::OpenStandardError())
# Edge can hand off to another process and exit its original launcher with 0.
# Hold the job for the test lifetime, not the lifetime of that launcher.
while (!$owner.HasExited -and $deadline.ElapsedMilliseconds -lt [int]$spec.timeoutMs) {
    if ($browser.HasExited -and $browser.ExitCode -ne 0) { exit $browser.ExitCode }
    Start-Sleep -Milliseconds 150
}
exit 124
