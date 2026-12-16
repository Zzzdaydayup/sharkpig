$ErrorActionPreference = 'Stop'

# System-wide key/mouse state for the transparent desktop bongo (no native npm dependency).
# Polls GetAsyncKeyState at ~80Hz and prints only state transitions: D/U <virtual-key>.
$source = @'
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class SpgGlobalKeys {
    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    public static void MainLoop() {
        int[] keys = new int[] {
            1, 2, 8, 9, 13, 20, 27, 32, 46,
            48, 49, 50, 51, 52, 53, 54, 55, 56, 57,
            65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77,
            78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90,
            91, 92, 160, 161, 162, 163, 164, 165, 191, 192
        };
        bool[] prev = new bool[keys.Length];
        while (true) {
            for (int i = 0; i < keys.Length; i++) {
                bool down = (GetAsyncKeyState(keys[i]) & 0x8000) != 0;
                if (down != prev[i]) {
                    prev[i] = down;
                    Console.WriteLine((down ? "D " : "U ") + keys[i]);
                    Console.Out.Flush();
                }
            }
            Thread.Sleep(12);
        }
    }
}
'@

Add-Type -TypeDefinition $source -Language CSharp
[SpgGlobalKeys]::MainLoop()
