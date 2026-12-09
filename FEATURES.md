# svelte-sheet: what is built

What svelte-sheet can do, feature by feature, measured against Google Sheets, the reference
for how a spreadsheet and its formulas behave. This is the one list of what is built and what
is not; it changes with the code.

The library is the engine and the grid. The controls this list names (the toolbar, the formula
bar, the File menu) are the spreadsheet example's (`examples/spreadsheet/src/lib/ui`): an app
copies them or builds its own.

**Yes**: built. **Partly**: the core of it works, the rest of the line says what is missing.
**No**: not built. Yes does not mean proven in daily use: the last section says how each part
was checked.

## The sheet

| Feature                 | Sheet  | What is there, what is missing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cells by address        | Yes    | `B3`, `$B$3`, `A1:C3`. A cell keeps what was typed; only cells that hold something are stored.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Size of a sheet         | Partly | 100,000 rows by 702 columns (A to ZZ), fixed. Sheets holds 20 million cells.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Length of a cell        | Partly | 5,000 characters. Sheets holds 50,000.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Numbers, text, booleans | Yes    | `12`, `-1.5`, `.5`, `1e3`, `12%`, `TRUE`; a leading apostrophe keeps text as text (`'0123`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Dates and times         | No     | A date is text. No date arithmetic, no date formats.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Several sheets (tabs)   | No     | One grid per sheet; no `Sheet2!A1`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Named ranges            | No     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Merged cells            | No     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Notes, links, pictures  | No     | A cell holds a value, a style and a kind.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Checkboxes              | Partly | A cell of the kind `checkbox` is TRUE or FALSE; a press on the box or Space ticks it. A box nobody ticked yet is blank. Missing: values of your own for ticked and unticked.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Dropdowns               | Partly | A cell of the kind `dropdown` takes one of up to 500 options, picked from a list at the cell. What is typed instead is kept and marked, where Sheets refuses it unless it is set to warn. The options are the cell's own settings, not read from a range, and a cell holds one of them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Small graphs in a cell  | Partly | A cell of the kind `sparkline` draws the numbers of a range as a line with a wash under it, coloured by its trend when asked to. Its range is shown and typed in the formula bar as `=SPARKLINE(B2:B5)`, and that typed into a plain cell makes a graph; it is not read inside a formula. In Sheets this is a function, `SPARKLINE`, with bars, columns and options; here it is a kind, and a line.                                                                                                                                                                                                                                                                                                                                                                                             |
| Kinds of your own       | Yes    | An app writes its own kinds of cells on the seam the three above use: a class in the engine, a view on the screen, a plugin.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Data validation         | Partly | A kind says which values its cell holds, and a cell that holds another is marked. A kind is set cell by cell: no rule over a range, no rule by a formula.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Insert, delete, move    | Partly | Rows and columns are put in, taken out and moved, and every formula, range and small graph keeps pointing at its cells. A row is who it is wherever it stands: putting one in writes one record, names no cell anew and rewrites no formula. A formula that named a cell of a row taken out reads `#REF!`, a range reaches what is left, undo brings it all back. From code; by keys, with whole rows or whole columns selected (Ctrl Alt = puts as many in before them, Ctrl Alt − takes them out); and in the example from the toolbar's menu and from a right-click menu, at the selection. Missing: moving from the screen (dragging a row's number or a column's letter). A row or column that was taken out leaves one small record in the store for good; a sheet file has none of them. |
| Sort and filter         | No     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Find and replace        | No     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Charts, pivot tables    | No     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## Formulas

| Feature                 | Sheet  | What is there, what is missing                                                                                                                                                      |
| ----------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Operators               | Yes    | `+ - * / ^ &`, the six comparisons, a sign in front, `%` behind. Sheets' order: `2^3^2` is 64, `-2^2` is 4.                                                                         |
| Coercions               | Yes    | A blank is 0, `""` or FALSE by its neighbour; text that reads as a number counts in arithmetic.                                                                                     |
| References and ranges   | Partly | Cells and ranges, with `$` anchors. Missing: whole columns and rows (`A:A`, `1:1`), other sheets.                                                                                   |
| Functions               | Partly | 33, listed below. Sheets has more than 400.                                                                                                                                         |
| Lookup functions        | No     | No VLOOKUP, XLOOKUP, INDEX, MATCH.                                                                                                                                                  |
| Date and time functions | No     |                                                                                                                                                                                     |
| Array formulas          | No     | A formula gives one value. A range where one value is expected is `#VALUE!`; nothing spills. No `{1,2}`.                                                                            |
| Errors                  | Yes    | `#DIV/0!`, `#VALUE!`, `#REF!`, `#NAME?`, `#NUM!`, `#N/A`, `#ERROR!` for a formula that does not parse.                                                                              |
| Circular references     | Yes    | Every cell of the circle shows `#CYCLE!` (Sheets: `#REF!`), whichever cell is asked first.                                                                                          |
| Precision               | Yes    | Full double precision inside; 15 significant digits where a number is shown or compared. `=0.1+0.2=0.3` is TRUE.                                                                    |
| Long chains             | Yes    | A running total down all 100,000 rows works out; a chain of cells is not a deep call stack.                                                                                         |
| Recalculation           | Partly | After a change every value is worked out again, each cell on first asking: the cells in view and what they read. A range is read only where the sheet is used. No dependency graph. |
| Copying a formula       | Yes    | Relative references move, anchored ones stay; one that leaves the sheet becomes `#REF!`.                                                                                            |
| Language of formulas    | Partly | English function names and a decimal point for everyone; arguments split by `,` or `;`. No localized names.                                                                         |
| Formula help            | No     | No suggestions while typing, no argument hints, no coloured references, no picking cells with the pointer.                                                                          |

The functions: `ABS` `AND` `AVERAGE` `AVERAGEIF` `CONCAT` `CONCATENATE` `COUNT` `COUNTA`
`COUNTIF` `IF` `IFERROR` `INT` `LEFT` `LEN` `LOWER` `MAX` `MEDIAN` `MID` `MIN` `MOD` `NOT` `OR`
`POWER` `PRODUCT` `RIGHT` `ROUND` `ROUNDDOWN` `ROUNDUP` `SQRT` `SUM` `SUMIF` `TRIM` `UPPER`.

Where a formula behaves differently from Sheets, beyond what is missing above:

- Text is compared letter by letter without regard to case, not in a language's alphabet.
- The criteria of `SUMIF`, `COUNTIF` and `AVERAGEIF` know no wildcards (`*`, `?`).
- `CONCAT` takes any number of arguments, ranges too (in Sheets: two values).
- An argument cannot be left out between two separators (`=IF(A1,,1)` does not parse).
- Of the errors, only `#REF!` can be written into a formula (`=#N/A` does not parse).
- Brackets and calls nest 64 deep at most.
- `IF` does not hand a range on.
- `=SPARKLINE(B2:B5)` typed into a cell makes a small graph there (a kind of cell), but it is
  no function: inside a formula, or with options, it is `#NAME?`, and a pasted or opened one
  is text.

## How cells are shown

| Feature                    | Sheet  | What is there, what is missing                                                                                                                                                                                                                                                            |
| -------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bold, italic               | Yes    |                                                                                                                                                                                                                                                                                           |
| Underline, strikethrough   | No     |                                                                                                                                                                                                                                                                                           |
| Typeface, size, colour     | No     | One typeface (the page's), one size, one ink. No fill colour, no borders.                                                                                                                                                                                                                 |
| Alignment                  | Partly | Left, centre, right; by content when not set (numbers right, text left). No vertical alignment.                                                                                                                                                                                           |
| Text that does not fit     | Partly | Text runs on over the cells to its right that show nothing and ends where the next cell that shows something begins; numbers are cut at the cell's edge. No wrapping.                                                                                                                     |
| Number formats             | Partly | Automatic, number, percent, euro, US dollar, with 0 to 10 decimal places. No custom formats.                                                                                                                                                                                              |
| Numbers by language        | Yes    | Shown with the reader's separators; a number typed with a decimal comma is one where that is usual.                                                                                                                                                                                       |
| Conditional formatting     | Partly | A kind can colour its cells by a condition: it names how a cell stands (its tone), and the stylesheet colours by that. The sparkline does, by its trend. No rules a person sets on a range, and none for plain cells.                                                                     |     |
| Column width               | Yes    | 48 to 640 px, by dragging the edge of a column's letter or from code. No fit to content.                                                                                                                                                                                                  |
| Row height                 | No     | Every row is 30 px high; that is what lets the grid draw only the rows in view.                                                                                                                                                                                                           |
| Freezing, hiding, grouping | No     | The column letters and row numbers stay in view; no frozen rows or columns of cells.                                                                                                                                                                                                      |
| Light, dark, contrast      | Yes    | `scheme` on the grid: light, dark, or the system's. In a contrast theme (the system's forced colours) the grid is drawn in the person's own colours: a tick, a marked option, the selection and the lines between the cells all show, and what a shade says elsewhere a frame says there. |

## The grid

| Feature                  | Sheet  | What is there, what is missing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drawing only what shows  | Yes    | Only the rows and the columns in view, and of those only cells with something in them.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Selecting                | Partly | A cell or one range: pointer, drag, Shift click, arrows, Shift arrows. Whole rows and whole columns: a press on a row's number or a column's letter (Shift click and a drag stretch them), Shift Space and Ctrl Space, Shift with an arrow. A style or a kind set on them reaches as far as the sheet is used, and a cell typed beyond that later does not have it. Missing: several ranges, a style of a row or column itself, the corner that selects everything.                                                     |
| Moving by key            | Partly | Arrows, Tab, Page Up and Down, Home, Ctrl Home, Ctrl A or Ctrl Shift Space (the used part). Missing: End, Ctrl with an arrow.                                                                                                                                                                                                                                                                                                                                                                                           |
| Typing into a cell       | Yes    | Typing opens the cell; Enter or F2 opens it with what is in it; Enter, Tab, Escape close it. Double click too.                                                                                                                                                                                                                                                                                                                                                                                                          |
| Working a cell's kind    | Yes    | A button in a kind's view takes a press itself, and the keys stay with the grid. Enter opens a dropdown's list at its cell (above it where there is no room below); arrows, Enter, Escape work it. Delete empties, and on empty cells takes the kind off.                                                                                                                                                                                                                                                               |
| Input methods            | Partly | One entry field holds the focus the whole time, so composed and dictated text arrives like typed text. Not tried.                                                                                                                                                                                                                                                                                                                                                                                                       |
| Formula bar              | Yes    | In the example: the selection's name and what is typed in the cell; for a small graph, `=SPARKLINE(B2:B5)`, which is typed there.                                                                                                                                                                                                                                                                                                                                                                                       |
| Undo, redo               | Yes    | Only your own changes; one action is one step.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Copy, cut, paste         | Partly | As text through the system clipboard (what the cells show, tab separated). Inside one sheet, formulas, styles and kinds come along. Missing: formats to and from other programs, paste special.                                                                                                                                                                                                                                                                                                                         |
| Fill handle              | No     | No dragging a cell's corner to fill.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Right-click menu         | Partly | The grid takes what an app puts around it (`around`, a menu's trigger) and selects what a right-click landed on first: the cell, or the whole row or column on a number or a letter, unless it is selected already. The example's menu puts rows and columns in and takes them out, each row of it with an icon; it opens from the keys too (Shift F10, the menu key; checked in Chrome alone) and by a long press. In a cell that is open for typing the browser's own menu stays. Missing: cut, copy and paste in it. |
| Touch                    | Partly | The grid scrolls, a tap selects and two taps open a cell (the grid counts them itself); a tap ticks a box and opens and picks from a list; a tap on a row's number selects the row. In Chrome's and Firefox's emulation of a touch screen. A long press opens the example's menu, in Chrome's emulation alone. Not tried on a phone.                                                                                                                                                                                    |
| Screen readers           | Partly | A grid with row and column counts; the entry field says the selected cell and what it shows. While a list is open the field names the list and the option the arrows are on, though the focus stays in the field. A list opened on a cell that holds none of its options has no marked option to name, and the list has no name of its own. Not audited, and nobody listened to it.                                                                                                                                     |
| Words in other languages | Yes    | What the grid says is passed as `labels`; English by default.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Files

| Feature        | Sheet | What is there, what is missing                                                                                |
| -------------- | ----- | ------------------------------------------------------------------------------------------------------------- |
| A sheet file   | Yes   | Plain JSON by address, with formulas, styles, kinds and column widths; a file read back gives the same sheet. |
| CSV out        | Yes   | The values as worked out. Text another program would run as a formula gets a leading apostrophe.              |
| CSV and TSV in | Yes   | Comma, semicolon or tab, found from the file; quotes; a semicolon file's decimal commas are read as numbers.  |
| Excel files    | No    | No `.xlsx`, no `.ods`.                                                                                        |
| Print, PDF     | No    |                                                                                                               |

## More than one person, and agents

| Feature              | Sheet  | What is there, what is missing                                                                                                                                                                                                                                                                                                                                      |
| -------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Changes cell by cell | Yes    | Every change is a diff of records with its source (`user`, `remote`); two writers of different cells both keep their work. A row put in is one record: two who put a row in at once both keep theirs, and what one types further down meanwhile is still in its cell.                                                                                               |
| A sync               | No     | The library sends nothing anywhere. An app listens to the store and puts in what arrives; the README shows how.                                                                                                                                                                                                                                                     |
| Conflicts            | No     | That is the sync's to decide. With records per cell, the usual rule is last write wins per cell. A row one person takes out while another types into it is out for both; what was typed stays in the store, in no cell.                                                                                                                                             |
| The others' cells    | Yes    | The grid draws each peer's range, cell and name flag in their colour. Where they are is the app's to know.                                                                                                                                                                                                                                                          |
| Pins on cells        | Yes    | What an app pinned to a cell or a range (`editor.pins`) shows as a flag at its corner and a frame around a range; a press tells the app. Nothing moves a pin: an app that keeps the cells by their id (`rangeId`) and asks where they stand (`whereRange`) has it stay on them, as a formula's range does. A pin on whole rows has its flag at the sheet's far end. |
| Comments, history    | No     |                                                                                                                                                                                                                                                                                                                                                                     |
| Edits from code      | Partly | `applySheetOps`: rows and columns taken out and put in, then clear, write, format and widths by address, from unchecked JSON, refused with a code when wrong. It cannot move a row or set a cell's kind; `Sheet.moveRows`, `Sheet.setKind` and the editor's do.                                                                                                     |
| Reading from code    | Yes    | `readSheet` gives what is typed and what it shows; `sheetErrors` lists the cells that show an error.                                                                                                                                                                                                                                                                |
| Working it from code | Yes    | `Editor` is part of the engine: selecting, typing, every key, copy and paste and undo run in a script or a test, no grid.                                                                                                                                                                                                                                           |

## How it was checked

In Node (`pnpm test`), 231 tests:

- **The formula engine**: 63 tests, written against what Google Sheets does: operators and
  their order, coercions, every function, errors, circles, a chain down all 100,000 rows,
  copying. Every function over a range is worked out twice on sheets made by chance, reading
  every cell it names and reading only the used part, and gives the same.
- **The sheet, files, CSV, number formats, edits from code**: 48 tests, among them two sheets
  kept in step through the store's diffs, undo that takes back only one's own changes, and
  that a file's rows become the same records, with the same refusals, as writing them to an
  empty sheet, and that whoever follows a sheet's values hears of a cell typed outside the
  part that was used. For kinds: a kind kept as data on the record, every way its name and
  settings are refused (`kind_invalid`), the trip into a file and back, CSV unchanged by a
  kind, a kind synced between an app that has it and one that has not, and a range's name
  moved like a formula's references. A byte order mark in front of text from outside is left
  out by the one reader that CSV, a paste and a sheet file go through.
- **The editor**: 60 tests drive it as the grid and a toolbar do, on the source with no Svelte
  and no browser: typing and keeping an entry, the selection, every key, the reader's
  language, formats, copy, cut and paste, undo steps, a document loaded whole, the cells of
  the columns in view, pins found by cell and selected as a press does (on whole rows too,
  which a pressed pin makes cells again), and that a reader of the sheet follows one signal
  however many cells it looked at. Eight are whole rows and columns: selected by number, letter and key and
  stretched; everything that makes them cells again (a press, an arrow, typing, a paste, a
  list opened, a document loaded); what a right-click selects and what it leaves selected;
  the keys that put them in and take them out, what a Mac makes of those keys, and
  `sheet_full`; that whole rows count as one column where columns are put in; and that a
  style, a kind, a copy, Delete and a cut on a whole column write three records on a sheet
  of five cells, not a hundred thousand. Twenty-one of them are the kinds: a kind set and taken off as one step, the
  three refusals (`kind_unknown`, `kind_invalid`, `value_invalid`), a value kept and marked,
  Space on boxes, a list worked by keys and everything that closes it, a list holding every one of its own options however the option is written (`007`, `10%`, `=x`), Delete twice, kinds
  through copy, cut and paste, a formula reading a cell of a kind, the values of a range, the sparkline's line, a kind's tone (a graph up or down by its trend, a tone of a kind's own), a graph's range as what its entry reads and takes, `=SPARKLINE(…)` typed into a plain cell and everything that is not one, a kind written in the test file, and a kind the editor does not know.
  One is where words run on to: the editor says for each drawn cell the column its words end
  at, the next cell in the row that shows something, and for which cells that is (plain
  words written from the left, never a cell of a kind). A graph without a range has an
  empty entry, so a range typed into its opened cell is its range, and a list says which of
  its options is marked through the hook every kind has.
- **What the editor reads**: 4 tests. The editor keeps what it reads up to date change by
  change. After each of 2,400 steps taken by chance (typing, emptying, cutting, pasting,
  styles, widths, kinds set and taken off, values written through a kind, Space and Enter,
  undo and redo, a script's block, someone else's change, someone else's kind (known, not
  known, and with settings its kind refuses), a document loaded) it reads the same as an
  editor handed the same records fresh, and the same as the store read record by record.
  Typing into a sheet of 36,000 cells takes no snapshot of the store, and neither does
  working cells through their kinds. The steps taken by chance include rows and columns put
  in, taken out and moved, by the person at the editor and by someone else.
- **Where a row stands**: 5 tests of the list that knows it (`core/axis.ts`), with no sheet:
  after rows put in, taken out and moved by chance it has every row where a plain list
  spliced the same way has it; a row that is gone keeps the place it had; two rows put in at
  one spot at one moment stand in the same order for both who put them in, and a third
  goes between them.
- **Rows and columns**: 35 tests. On the sheet: a row put in moves what is below it and
  writes one record; a row taken out takes its cells, a formula that named one reads
  `#REF!`, a range reaches what is left; columns the same, a width going with its column;
  rows and columns moved; `sheet_full`; a cell's id and where it stands; that nothing typed
  is read as the name of a row; every record checked as what it is; a file and an agent's
  edit by place. On a sheet of 90,000 cells, twenty rows and columns put in at the top are
  40 records and no snapshot of the store. Two sheets that exchange their changes in either
  order end up the same when one puts a row in while the other types below it, when both
  put a row in at the same place, and when one takes a row out while the other types into
  it. On the editor: rows put in at the selection, as many as it has, each one undo step;
  the selection, an entry being typed and an open list staying with their cells when
  someone else puts a row in, and whole rows staying whole rows; what was copied pasted as it stands now; a graph's range
  following its cells; a graph and a file saved by the version before, read as they are (that
  graph's range stays words until it is set again). A range held by its id (`rangeId`,
  `whereRange`): it moves with its cells, takes in a row put in between its ends, reaches as
  far as what is left when an end is taken out and stands nowhere once nothing is left; it
  follows rows and columns that are moved as its two corners do; whole rows have an id too;
  what is no range's id stands nowhere, on a fresh sheet and on a changed one alike; two
  people who hold the same id have the same cells, whoever put a row in meanwhile; and
  whoever asked the sheet or the editor is told when the cells move (the sheet tells nothing
  when a value is typed). Last, two editors are taken through the same 1,500 steps by chance
  (everything a person does, rows and columns put in, taken out and moved among it, whole
  rows and columns selected by number and key, a right-click and what a menu does, a range
  held by its id and a pin pressed), one on
  a fresh sheet, one on a sheet whose rows and columns were put in, taken out and moved
  while it was still empty: after every step both read the same by place (cells, what is
  drawn, widths, the selection and whether it is whole rows or columns, where every held
  range stands, the pins, the file, CSV, an agent's read).
- **The package as it ships**: 5 tests read the built package the way an app does: the list of
  what the engine exports, a sheet and an editor worked from `dist` without Svelte, and that
  the engine imports nothing from outside but the store.
- **A kind from outside**: 2 tests write a kind against the built package and its public names only: its class worked in Node (with an entry of its own), and its view drawn by the grid from the plugin the editor
  was given.
- **The grid's markup**: 9 tests render `Grid` to HTML on the server and read it: the sheet,
  the words, the others, the pins (a flag, a framed range, the one being looked at, a title
  said on its cell), the library's own kinds with their views, a list open at its cell (named
  on the entry field, with the option that is marked, and no longer once it is closed) and
  a marked cell, a kind without a view and a kind nobody brought, whole rows and columns with
  their numbers and letters marked, and a grid rendered by what an app put around it.

In a browser (`pnpm test:browser`), 44 tests work the built example in Chrome, with a pointer
and keys, and save pictures of what they saw to `pictures/`. All but four pass in Firefox, where
they run only when asked for (`pnpm test:browsers`), and the four are not run there: the long
press, which is sent through Chrome's own protocol, the menu opened from the keys, because
the Firefox the test tool brings hands Shift F10 and the menu key to the page and makes no
menu event from them, the contrast theme, which is put on in Chrome, and the cells standing
still, which is tried with scrollbars that Chrome is asked to give room. A change redrawn is
checked here too: the editor's values are signals, and only a browser shows that the grid
follows them:

- **The page**: the grid fills the page under the tools and never makes the page scroll; a
  cell, the ring and the open cell's field have the measures the grid counts with; light and
  dark, by the system's setting.
- **An app's colours**: a rule of an app's that stands before the library's stylesheet still
  wins over the defaults, the selection follows the app's ink, and what the app did not set
  keeps its default.
- **The cells stand still**: in a Chrome whose scrollbars take room, as on a desk with a
  mouse, at 640, 1024 and 1280 px, and on a page the size of a phone with touch (390 px,
  where a tool is larger): every tool, the formula bar's row and the top of the cells
  are in the same place whichever cell is selected (plain, money, a share, a box, a list,
  stars, a graph, a whole row) and while the line that says what was refused shows, which
  lies over the foot of the cells; a list's options are typed inside the formula bar's row;
  and two presses near the top of a list's cell, coming from a plain cell, open that cell.
  On the controls before, the tools' row grew with a list's options and with the longer
  names, got a scrollbar at 1024 px, and the second press landed a cell higher: the same
  test fails there in 32 places.
- **A contrast theme**: with the system's forced colours on (Chrome's own emulation of them,
  light and dark), read off pictures of the page, point by point: a ticked box is filled and
  its tick shows, a star that is given differs from one that is not, the lines between the
  rows are there, the letter and the number of the selected cell are framed, a whole row's
  number, a list's marked option, a tool that is switched on and the row of a menu the keys
  are on stand out from their neighbours and are still letters, the mark of a cell whose
  kind does not hold its value is a corner, a pin's flag is filled and its label read, a
  list and a menu have a line around them, and an app's own palette changes none of it. The
  same test on the stylesheets before this fails in fifteen places.
- **Only what shows**: about a screenful of rows is in the page, at the top of a sheet and 400
  and 900 rows down; the letters and numbers stay in view while the cells scroll.
- **Selecting**: a click, a drag, a Shift click; arrows, Shift with arrows, Tab, Home, Ctrl
  Home, Page Down, Ctrl A, Escape; the sheet scrolls to the selected cell and grows with it.
- **Typing**: typing opens the cell, Enter, Tab and Escape close it, Enter, F2 and a double
  click open it with what is in it; a formula works out and what depends on it follows;
  Delete, undo and redo; a number with a decimal comma in German.
- **The clipboard**: Ctrl C, X and V through the browser's clipboard: what the cells show
  goes out, cells pasted in the sheet bring formulas and formats, text from elsewhere is typed
  in; in an open cell they are the field's own.
- **A column's width**: dragged by the edge of its letter, shown while dragged, kept on
  release, held at the least width, undone.
- **The example's controls**: the toolbar formats the selection and leaves the keys with the
  grid, its menu hands them back, a tool names itself when pointed at; the formula bar writes
  into the cell; the File menu opens a CSV as the sheet, refuses a file that is none, and
  downloads the sheet and a CSV; the sheet is kept in the browser over a reload, also one made at once after a change or after an undo, before the moment it is written down in has passed, and when the page is put in the background (said by a script: the test tool cannot hide a page); the links to
  the documentation and to the code stand at the far end of the tools, each names itself, and
  a press on one leaves the keys with the grid.
- **Kinds of cells**: a box, a list, the example's stars and a small graph drawn in their cells, in light and dark; the graph follows the cells it reads, and its colour follows its trend. A press on a box ticks it, two presses are two, a press beside it only selects, and with Shift a press on a box stretches the selection and ticks nothing; Space ticks the selection's boxes; the
  keys stay with the grid. A list opens under its cell by its caret and by Enter, picks by
  pointer and by keys, closes by Escape, by its caret, by a press elsewhere and when the keys
  leave the grid; at the bottom of the view it opens above its cell, at the right edge it
  stays inside, a long one scrolls in itself without moving the sheet. What a kind does not
  hold shows as words with the mark. The toolbar names a cell's kind and sets one on a selection, and a dropdown's options are typed at the end of the formula bar's row; in its menu a kind's row has the icon of what it draws in a cell, a plain cell none, and the names stand in one line (the File menu's rows have no icons). A graph's range is shown in the formula bar as `=SPARKLINE(…)` and taken from it, from F2 and from typing over the cell (a graph with no range yet has an empty entry, and what is typed into it opened by F2 is its range), and `=SPARKLINE(B2:B5)` typed into a plain cell makes a graph; text that is no range shows, marked, until Delete brings the graph back; a dropdown made of cells that hold prices offers the numbers, and holds them. A kind is copied, cut and pasted with its cell, a cell that shows nothing too (but not when the clipboard holds a file instead);
  Delete empties, then takes the kind off. A kind the page does not have shows as a plain
  cell and stays in the file.
- **A list, for a screen reader**: while a list is open the entry field keeps the focus and
  names the list as what it controls and the marked option as where the keys are; the names
  are found on the page, follow the arrows, are gone when the list closes, and no option is
  named while none is marked. In Chrome the same is read from the tree a screen reader gets:
  the field is a text box that controls a list box, and its active one is the option
  "Arrived", then "Sent" after an arrow up.
- **Rows and columns**: the example's menu puts a row in above the selection and hands the
  keys back: the rows below stand a row lower, every formula still names its own cells, the
  total whose range the row went into holds it, the new row is selected and typed into at
  once, and the small graph draws its cells where they stand now. The menu says how many
  rows and columns the selection has; two rows taken out are one undo step; a column put in
  leaves each width with its column, and is taken out again.
- **Whole rows and columns**: a press on a row's number selects the row across the sheet, with
  its number marked (in dark too), a Shift click and a drag over the letters stretch, and the
  grid is no taller and no wider for it; a press on a number does not send the grid sideways;
  Shift Space, Ctrl Space and Shift with an arrow do the same from the keys and type no
  space; bold on whole columns reaches the last row that is used and no further.
- **The right-click menu**: it opens where the pointer is, for the cell that was pressed; a
  right-click elsewhere moves it and the selection; on a cell of the selection the selection
  stays and the menu counts it; on a row's number it is the whole row and what is done to
  rows, with the keys that do the same named, and on a column's letter the same for
  columns; what it does is one undo step and the keys are the grid's again; Shift F10 opens
  it at the selected cell, and the arrows and Enter work it, and the menu key opens it too
  (both in Chrome alone); in a cell open for typing no menu of the example's opens. With
  whole rows or columns selected, Ctrl Alt = puts as many in and Ctrl Alt − takes them out,
  and with cells selected they do nothing; with no room at the end of the sheet the page says
  so until the sheet next changes.
- **Other people**: their cell, range and flag in their colour, out of the pointer's way.
- **Pins**: a flag at the top right corner of one cell, a frame around a range in the pin's
  colour, a labelled flag on the line above its cell and inside it in the first row; a press on
  a flag selects the pin's cells, tells the app and leaves the keys with the grid; with Shift
  it stretches the selection and tells nothing; the rest of a pinned cell is pressed as any
  cell. A labelled flag reaches over the line into the row above: a press with Shift and a
  right-click on that part mean the flag's own cell all the same, the menu opens for it and
  the app is told of no press; two presses on a flag are two presses and open no cell.
- **A phone's width** (the browser's emulation of a touch screen): the page fits, the tools
  scroll sideways and are larger (44 px, and the formula bar's field as tall), a tap selects,
  two taps open a cell. A tap on the cell beside it first, or a second tap a moment later,
  do not. A tap ticks a box, two taps tick and
  untick it and open no cell; a tap on a caret opens the list on the screen, with rows 40 px
  high, and a tap picks from it; a tap on a star gives that many. A tap on a row's number selects the
  row; a finger held on a cell or on a number opens the menu there, which names no keys. A
  tap on a pin's flag presses the pin; a finger held on it opens the menu for the flag's cell
  and presses no pin (held: in Chrome's emulation alone).
- **A grid with almost no room**: a cell wider or taller than the grid is shown from its
  start, and the sheet is not scrolled when it appears.
- **A sheet of 12,000 cells** (1,000 rows by 12 columns, a twelfth of them formulas, and one
  cell that adds up all of them): a change and a jump to the last row are each drawn within a
  frame or two, and about a screenful of rows is in the page.
- **A wide sheet** (200 rows by 600 columns): fourteen columns' letters and about 400 cells
  are in the page, at the start and at the far end; a jump across is drawn within a frame or
  two, and a press there selects the cell under it. Words in a cell left of the columns in
  view run on into view, and end at the next cell that holds something: their cell is as wide
  as the way there, and words longer than that way and the cell together do not come out
  again on its far side.
- **The last of 100,000 rows**: the grid is three million px tall, the last row is reached,
  shown at the bottom with its number, and typed into.
- **A sheet the size of a 5 MB file** (33,000 rows by 20 columns, 660,000 cells): loading it
  into the editor takes one to two seconds; a total over a whole column, a change to one of
  its numbers and a jump to the last row are each drawn in the next frame, with fewer than
  400 cells in the page.

The documentation pages are tested where they are built, in the repository of the
documentation site, on the built pages in Chrome: every page opens at its address with its
title, and at a phone's width none is wider than the screen, with the pages behind Menu; the
sheet on the home page does not take the keys when the page opens, and works when pressed (a
number typed, the totals following, undo from the toolbar); every example on the scripting
page runs the code it shows; so does every example on the page about kinds, where the kind
the page writes is drawn and worked on the page's own sheet; the formulas page works its
examples out and lists the engine's own functions; the reference has the editor, the sheet,
the class a kind extends and the grid from the source; the demo opens beside the pages; an
address with no page says so. More tests there read the built pages as files, with no
browser: every page says where to change it, and every link inside the site leads to a file
that is there.

**Types and build**: the package and the example type-check (`pnpm check`), the package is
built by svelte-package and passes publint, and the example builds with Vite.

Not checked:

- Safari, and any browser on another system or on a phone. Besides Chrome, the example's tests
  were run in Firefox 159 as the test tool builds it, on Linux and without a window; touch
  there, as in Chrome, is the browser's emulation. WebKit, Safari's engine, was not run. The
  number of rows a sheet holds comes from how tall an element a browser lays out; that 100,000
  rows fit was seen in Chrome and in Firefox.
- The right-click menu opened from the keys (Shift F10, the menu key) in any browser but
  Chrome. The event a menu opens on is the browser's own answer to those keys, and the test
  tool's Firefox does not give it; a right-click there opens the menu and Escape hands the
  keys back.
- Pins that follow their cells, in a page. That `whereRange` tells whoever asked when the
  cells move is held in Node, on the signal it reads; the documentation's few lines that set
  the pins again from an effect were not run in a browser, and no test puts a row in above a
  pin on the screen.
- Memory in a browser. In Node a sheet takes a little under 400 bytes for each filled cell
  (256 MB for 660,000 cells, 743 MB for two million), most of it the store's record and
  signal per cell.
- What works on a range cell by cell and is not held back by the size of a sheet any more:
  a style set on a range writes a record for every cell of it, an agent's read gives every
  cell of the range it names, a copy takes every cell of the selection. On all 660,000 cells
  of a sheet, in Node: a copy takes 1.5 seconds, a style 5, emptying it 4, and the undo of
  either 3. The last three are a write to the store per cell.
- A kind on a large range, in a browser. In Node, a dropdown set on a column of 100,000 cells
  takes 0.5 to 0.6 seconds and is 100,000 records; a value written to each of them, emptying
  them and taking the kind off again take about as long each, the undo of one 0.35 seconds. A
  dropdown's options are kept on every one of its cells: in memory once, in the file each
  time (8.6 MB for that column with three options).
- Dragging from a button in a kind's view: a press that starts on a box, a caret or a star is
  the button's, so a selection cannot be dragged out from there (Shift with a press, or the
  keys, stretch it).
- A dropdown with hundreds of options on a screen: the list scrolls, and 30 were tried.
- A real phone or tablet: the on-screen keyboard, a finger's drag, pinch zoom.
- Input methods and dictation (the entry field is built for them; nobody composed text in it).
- A contrast theme on a real system (Windows' contrast themes, whose colours a person
  picks), and in any browser but Chrome. What is checked is Chrome's emulation of forced
  colours, with the two palettes it has.
- A screen reader, and an accessibility audit. The buttons in the library's own views (a box,
  a caret) are for the pointer and hidden from a screen reader, which hears the cell through
  the entry field; nobody listened to that. That the field names an open list and its
  marked option was read in the tree Chrome hands a screen reader, where both are found and
  the second follows the arrows; what a screen reader says of it was not heard. A list opened
  on a cell that holds none of its options marks none, so the field names only the list, and
  a screen reader may say nothing of the opening; the list has no name of its own.
- The clipboard to and from another program (the tests copy and paste within one page).
- Daily use: nobody has worked in a sheet with this for a day.
