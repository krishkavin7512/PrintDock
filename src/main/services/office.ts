import { execFile } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'

export const OFFICE_EXTENSIONS = ['.doc', '.docx', '.rtf', '.odt', '.xls', '.xlsx', '.ods', '.csv', '.ppt', '.pptx', '.odp', '.txt']

/**
 * Converts an Office document to PDF with the copy of Microsoft Office
 * installed on this PC (COM automation), so PrintDock can render it like any PDF.
 */
export function convertToPdf(input: string): Promise<string> {
  const ext = extname(input).toLowerCase()
  const out = join(mkdtempSync(join(tmpdir(), 'printdock-office-')), `${basename(input, ext)}.pdf`)
  const app = ['.xls', '.xlsx', '.ods', '.csv'].includes(ext) ? 'excel' : ['.ppt', '.pptx', '.odp'].includes(ext) ? 'powerpoint' : 'word'
  // Paths travel in environment variables, so no quoting is needed inside the script.
  const scripts: Record<string, string> = {
    word: `$w = New-Object -ComObject Word.Application; $w.Visible = $false; $w.DisplayAlerts = 0
      try { $d = $w.Documents.Open($env:PD_IN, $false, $true); $d.ExportAsFixedFormat($env:PD_OUT, 17); $d.Close(0) } finally { $w.Quit() }`,
    excel: `$x = New-Object -ComObject Excel.Application; $x.Visible = $false; $x.DisplayAlerts = $false
      try { $b = $x.Workbooks.Open($env:PD_IN, 0, $true); $b.ExportAsFixedFormat(0, $env:PD_OUT); $b.Close($false) } finally { $x.Quit() }`,
    powerpoint: `$p = New-Object -ComObject PowerPoint.Application
      try { $s = $p.Presentations.Open($env:PD_IN, -1, 0, 0); $s.SaveAs($env:PD_OUT, 32); $s.Close() } finally { $p.Quit() }`
  }
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', scripts[app]], {
      env: { ...process.env, PD_IN: input, PD_OUT: out },
      timeout: 120000,
      windowsHide: true
    }, (err, _stdout, stderr) => {
      if (err) {
        const hint = /80040154|Class not registered|ComObject/i.test(stderr + err.message)
          ? `Microsoft ${app === 'word' ? 'Word' : app === 'excel' ? 'Excel' : 'PowerPoint'} isn't installed, so PrintDock can't open this file. Save it as PDF first.`
          : `Couldn't convert this file: ${(stderr || err.message).split('\n')[0]}`
        reject(new Error(hint))
      } else resolve(out)
    })
  })
}
