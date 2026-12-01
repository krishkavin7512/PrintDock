/**
 * Maintenance tasks, step by step, the way the printer's own web page runs
 * them on this model (PIXMA G4780). Every task starts only after the user
 * presses a button, and each printer step waits for the one before to finish.
 */

export type FlowStep =
  /** Something the user does first (load paper etc.), confirmed with a button. */
  | { type: 'confirm'; text: string; button: string }
  /** A job on the printer, followed until it ends. */
  | { type: 'job'; cgi: string; doing: string }
  /** A yes/no question; "No" cancels the waiting printer task and stops. */
  | { type: 'ask'; text: string }

export interface Flow {
  id: string
  title: string
  summary: string
  ink: 'none' | 'little' | 'some' | 'lots'
  paper: string | null
  steps: FlowStep[]
  done: string
}

export const FLOWS: Flow[] = [
  {
    id: 'nozzle-check',
    title: 'Nozzle check',
    summary: 'Prints a test pattern so you can see whether any ink nozzles are blocked.',
    ink: 'little',
    paper: '1 sheet of A4 plain paper',
    steps: [
      { type: 'confirm', text: 'Load one sheet of A4 plain paper in the rear tray.', button: 'Print the pattern' },
      { type: 'job', cgi: 'ut_nozzle_check.cgi', doing: 'Printing the nozzle check pattern…' }
    ],
    done: 'Look at the printed pattern. If any lines are missing or broken, run Cleaning, then check again.'
  },
  {
    id: 'cleaning',
    title: 'Cleaning',
    summary: 'Clears blocked nozzles. Run it only when a nozzle check shows gaps.',
    ink: 'some',
    paper: null,
    steps: [
      { type: 'confirm', text: 'Cleaning uses some ink and takes about a minute. No paper is needed.', button: 'Start cleaning' },
      { type: 'job', cgi: 'ut_normal_cln.cgi', doing: 'Cleaning the print head…' }
    ],
    done: 'Cleaning finished. Print a nozzle check to see if it helped.'
  },
  {
    id: 'deep-cleaning',
    title: 'Deep cleaning',
    summary: 'Stronger cleaning for gaps that two normal cleanings did not fix.',
    ink: 'lots',
    paper: null,
    steps: [
      { type: 'confirm', text: 'Deep cleaning uses a lot of ink and fills the maintenance cartridge faster. Use it only after two normal cleanings, and wait 24 hours before running it again.', button: 'Start deep cleaning' },
      { type: 'job', cgi: 'ut_deep_cln.cgi', doing: 'Deep cleaning the print head…' }
    ],
    done: 'Deep cleaning finished. Print a nozzle check to see the result.'
  },
  {
    id: 'head-alignment',
    title: 'Print head alignment',
    summary: 'Fixes jagged or doubled lines. The printer prints a pattern, then scans it.',
    ink: 'some',
    paper: '1 sheet of A4 plain paper',
    steps: [
      { type: 'confirm', text: 'Load one sheet of A4 plain paper in the rear tray.', button: 'Print the pattern' },
      { type: 'job', cgi: 'ut_frod_print.cgi', doing: 'Printing the alignment pattern…' },
      { type: 'ask', text: 'Did the pattern print correctly, without smudges or gaps?' },
      { type: 'confirm', text: 'Place the printed sheet face down on the scanner glass, lined up with the corner mark, and close the lid.', button: 'Scan and align' },
      { type: 'job', cgi: 'ut_frod_scan.cgi', doing: 'Aligning the print head…' }
    ],
    done: 'The print head is aligned. You can take the sheet off the glass.'
  },
  {
    id: 'roller-cleaning',
    title: 'Roller cleaning',
    summary: 'Cleans the paper feed rollers when paper slips or does not feed.',
    ink: 'none',
    paper: '3 sheets of A4 plain paper',
    steps: [
      { type: 'confirm', text: 'Take all the paper out of the rear tray. The rollers turn without paper first.', button: 'Start' },
      { type: 'job', cgi: 'ut_roller_asf_cln.cgi', doing: 'Cleaning the rollers…' },
      { type: 'confirm', text: 'Now load 3 or more sheets of A4 plain paper in the rear tray.', button: 'Continue' },
      { type: 'job', cgi: 'ut_roller_asf_cln.cgi', doing: 'Cleaning the rollers with paper…' }
    ],
    done: 'Roller cleaning finished.'
  },
  {
    id: 'bottom-plate-cleaning',
    title: 'Bottom plate cleaning',
    summary: 'Cleans ink off the inside of the printer when the backs of pages get smudged.',
    ink: 'none',
    paper: '1 sheet of A4 plain paper',
    steps: [
      { type: 'confirm', text: 'Take all the paper out of the rear tray. Fold one sheet of A4 plain paper in half across its width, unfold it, and load only that sheet with the open side facing you.', button: 'Start cleaning' },
      { type: 'job', cgi: 'ut_platen_cln.cgi', doing: 'Cleaning the bottom plate…' }
    ],
    done: 'Done. If the sheet came out smudged, run it once more.'
  }
]
