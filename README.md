# DarkKnightPDF

Dark mode PDF reader - portable, tabbed, with recent files.

It uses Electron but my eyes don't care.

![DarkKnightPDF screencast](docs/darkknightpdf.gif?raw=true)

A fork of [NightPDF](https://github.com/Lunarequest/NightPDF) by
[Advaith Madhukar](https://github.com/Lunarequest) ("Lunarequest"), rebranded
and extended with:

- **A portable config** - settings, keybinds and recent files are stored next to
  the executable, so the whole folder can live on a USB stick and travel
  between machines.
- **File > Open Recent** - the last 10 documents you opened, with entries that
  point at deleted files dropped automatically.

Everything else - the tabbed interface, dark rendering, search, zoom, print,
annotations - is NightPDF as it was.

> **Why this fork exists.** NightPDF was the only dark-mode PDF reader I could
> find that I actually liked, and its author
> [archived the repository on 14 August 2024](https://github.com/Lunarequest/NightPDF),
> so it is read-only and no longer maintained. This fork exists to keep that
> reader available. The upstream repo, its 319 commits, its 327 stars and its 15
> open issues are all still there to read - the code and the issues are the
> historical record, and this fork stands on top of them.

## Project status

**No further updates are planned for this fork.** It does what I need it to do,
and I am not planning new features, version bumps or regular releases.

That said, **pull requests are genuinely welcome** - I would rather take a
contribution than let something useful rot. I am just realistic about capacity,
so the shape of a PR matters more than usual:

- The best PRs are **small and self-contained** - a fix, a platform
  correction, a small addition that does not restructure anything. Those are
  cheap to review and quick to land.
- Please **keep the existing structure and internal naming** where you can. The
  internal type and function names are still `NightPDF` on purpose, so that
  merging upstream changes stays tractable; renaming things makes a PR much
  more work for both of us.
- For anything larger, **open an issue first** so we can agree on scope before
  you write the code. That way the work isn't thrown away.
- **Expect no active maintenance.** Merged changes get no ongoing support, and
  nothing is backported or rebroken on your behalf. If that is not a good deal,
  a personal fork is a perfectly reasonable alternative.

## Download Binaries

![DarkKnightPDF logo](docs/darkknightpdf_small.png?raw=true)

Grab the Windows **portable** `.exe` from the
[latest release](https://github.com/ArtClark/DarkKnightPDF/releases/latest) if
you want the no-install version - it keeps its config in a `data` folder
beside itself. There is also a normal installer for Windows, and `.dmg` /
`.AppImage` / `.deb` / `.rpm` builds.

## Open Recent

`File > Open Recent` lists the last 10 PDFs you opened, most recent first,
numbered so you can spot the one you want at a glance. Entries come from every
way a file can be opened:

- `File > Open...` (`Ctrl+O`)
- dragging a PDF onto the window
- the command line (`DarkKnightPDF report.pdf`)
- opening a PDF from the file manager, if DarkKnightPDF is the default handler
- clicking the entry in this menu

Recent files are local paths, so a list copied to another machine will mostly
be dead. Rather than offering entries that cannot open, they are pruned the
first time the app looks at the list. `Clear Recent Files` empties it by hand.

## Portable config

The app works out where its config belongs rather than assuming one fixed
layout, because "portable" means something slightly different to every
packager. It probes a short list of candidates and takes the first one it can
actually write to:

| Situation                                                  | Config location                                  |
| ---------------------------------------------------------- | ------------------------------------------------ |
| Inside a PortableApps.com package                            | `<package>/Data/config.json`                     |
| electron-builder `portable` build                            | `data/config.json` beside the executable you ran  |
| Any other packaged run                                       | `data/config.json` beside the executable         |
| `yarn dev` / `yarn start`                                    | `%APPDATA%/darkknightpdf/config.json`            |

The PortableApps.com case is detected by looking for `AppInfo/appinfo.ini`
beside the executable, walking up a few levels - the same marker a PAF scanner
uses. It is checked before "beside the executable" because a PAF package keeps
user data in `Data/`, not next to the binary, and it works whether you start
the app through the PAF launcher or double-click it in `App/` directly.

If none of the candidates is writable - a machine-wide install under
`Program Files`, a read-only stick - the app logs a warning and falls back to
the per-user location rather than failing to start.

To reset everything, delete the `config.json` in whichever folder applies.

## Development

### Requirements

-   node: v20.x or newer
-   yarn: 4.x (bundled - run `yarn` through the checked-in release, no global install needed)

### Instructions

1. Install dependencies

```bash
yarn
```

2. Run

```bash
yarn dev
```

### Building a release

```bash
yarn dist
```

Builds for the current platform. Output lands in `dist/`.

Useful checks while working:

```bash
yarn typecheck   # tsc --noEmit
yarn lint        # biome check
yarn build       # compile to out/ without packaging
```

## CLI

```
Usage: DarkKnightPDF [-p] <pdf>

Positionals:
  pdf, pdf  The pdf to open                                             [string]

Options:
      --help     Show help.                                              [boolean]
      --version  Show version number                                      [boolean]
  -p, --pages    The page to open in the pdf                              [number]

Examples:
  DarkKnightPDF -p 5 pdf.pdf  Loads pdf on the 5th page
```

## Limitations

There is limited support for XFA forms, and saving forms with filled-in data.
This is inherited from upstream and is not something I plan to fix - see
[Project status](#project-status). A PR that does fix it would be very welcome.

## Credits and licensing

DarkKnightPDF is a fork of **NightPDF** and is released under the same licence,
so the whole work remains **GPL-2.0-only**.

### Attribution

**NightPDF** - *Dark Mode PDF Reader built using Electron and PDF.js*
Copyright &copy; 2021 [Advaith Madhukar](https://github.com/Lunarequest)
(`Lunarequest`) - <https://github.com/Lunarequest/NightPDF>

NightPDF is the original work, and this fork is derived from it. It was
[archived read-only by its author on 14 August 2024](https://github.com/Lunarequest/NightPDF)
and is no longer maintained. Advaith Madhukar is the original author and holds
copyright in the original work; this fork does not change the licence, and
GPL-2.0's terms continue to apply to the whole of DarkKnightPDF, fork changes
included.

Everything DarkKnightPDF adds on top of - the portable config, the
`File > Open Recent` menu, the rebrand - is likewise released under
GPL-2.0-only.

The internal type and function names were deliberately left as `NightPDF` so
that the diff against upstream stays small and remains reviewable.

### Other licences

-   [NightPDF](https://github.com/Lunarequest/NightPDF) is under [GPLv2 only](LICENSE)
-   [Electron](https://github.com/electron/electron) is under [MIT](https://github.com/electron/electron/blob/master/LICENSE)
-   [PDF.js](https://mozilla.github.io/pdf.js/) is under [Apache License 2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE)
