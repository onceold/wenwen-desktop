$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class DesktopWindows {
 [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h,int m,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint id);
 [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access,bool inherit,uint id);
 [DllImport("kernel32.dll")] public static extern IntPtr VirtualAllocEx(IntPtr p,IntPtr a,UIntPtr size,uint type,uint protect);
 [DllImport("kernel32.dll")] public static extern bool ReadProcessMemory(IntPtr p,IntPtr a,byte[] bytes,int size,out IntPtr read);
 [DllImport("kernel32.dll")] public static extern bool VirtualFreeEx(IntPtr p,IntPtr a,UIntPtr size,uint type);
 [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr p);
 [StructLayout(LayoutKind.Sequential)] public struct Point {public int x,y;}
 [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h,ref Point p);
 public static int[][] Positions(IntPtr h) {
  uint pid; GetWindowThreadProcessId(h,out pid);
  var process=OpenProcess(0x438,false,pid);
  if(process==IntPtr.Zero) throw new Exception("Cannot read desktop positions");
  IntPtr memory=IntPtr.Zero;
  try {
   memory=VirtualAllocEx(process,IntPtr.Zero,(UIntPtr)8,0x3000,4);
   if(memory==IntPtr.Zero) throw new Exception("Cannot allocate desktop query");
   int count=Math.Min(10000,SendMessage(h,0x1004,IntPtr.Zero,IntPtr.Zero).ToInt32());
   var result=new System.Collections.Generic.List<int[]>();
   for(int i=0;i<count;i++) {
    if(SendMessage(h,0x1010,(IntPtr)i,memory)==IntPtr.Zero) continue;
    var b=new byte[8]; IntPtr read;
    if(!ReadProcessMemory(process,memory,b,8,out read) || read.ToInt64()!=8) continue;
    var pt=new Point{x=BitConverter.ToInt32(b,0),y=BitConverter.ToInt32(b,4)};
    ClientToScreen(h,ref pt); result.Add(new[]{pt.x,pt.y});
   }
   return result.ToArray();
  } finally {if(memory!=IntPtr.Zero)VirtualFreeEx(process,memory,UIntPtr.Zero,0x8000); CloseHandle(process);}
 }
 public delegate bool Callback(IntPtr h, IntPtr p);
 [DllImport("user32.dll")] public static extern bool EnumWindows(Callback callback, IntPtr p);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr after, string cls, string title);
 public static IntPtr Find() {
  IntPtr result=IntPtr.Zero;
  EnumWindows((h,p)=> {
   var view=FindWindowEx(h,IntPtr.Zero,"SHELLDLL_DefView",null);
   if(view!=IntPtr.Zero) result=FindWindowEx(view,IntPtr.Zero,"SysListView32",null);
   return result==IntPtr.Zero;
  },IntPtr.Zero);
  return result;
 }
}
'@
$handle = [DesktopWindows]::Find()
$items = @()
if ($handle -ne [IntPtr]::Zero) {
 $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
 $condition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::ListItem)
 foreach ($item in $root.FindAll([System.Windows.Automation.TreeScope]::Children, $condition)) {
  $r = $item.Current.BoundingRectangle
  if (-not $item.Current.IsOffscreen -and $r.Width -gt 0 -and $r.Height -gt 0) {
   $items += @{name=$item.Current.Name; x=$r.X; y=$r.Y; width=$r.Width; height=$r.Height}
  }
 }
}
if ($items.Count -eq 0 -and $handle -ne [IntPtr]::Zero) {
 $positions = [DesktopWindows]::Positions($handle)
 for ($i=0; $i -lt $positions.Length; $i++) {
  $items += @{name=('Desktop icon ' + ($i+1)); x=$positions[$i][0]; y=$positions[$i][1]; width=48; height=48}
 }
}
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
ConvertTo-Json -InputObject $items -Compress
