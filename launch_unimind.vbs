Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "D:\studia\Unimind"
WshShell.Run """D:\studia\Unimind\.venv\Scripts\pythonw.exe"" ""D:\studia\Unimind\desktop_app.py""", 0, False
