# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org). Each release names the GenOffice version it is based on. A breaking change comes with the steps to migrate.

## [Unreleased]

Based on GenOffice v0.15.259 and the commits after it, up to `048c683e`.

### Added

- Word, Excel and PowerPoint editors that open, edit and save files in the browser. The README lists what does not work yet.
- GenOffice's application menu in the three editors, behind a button in front of the save button. F10 opens it too. Entries that a browser cannot carry out are left out.
- The keyboard shortcuts of that menu, also while the keyboard is set to Korean, except the few that a browser keeps for its own windows and tabs.
- A question about unsaved edits before Excel or PowerPoint opens another file over the document.
- Korean text on slides has the width of its font, and a changed text box keeps the size that GenOffice gives it.
- A font is found by its Korean and by its English name, once you let the browser list your fonts.
- Printing from the Word editor. Each page of the document becomes one sheet of its own paper size.
- A command line that creates, reads, changes and checks Word, Excel and PowerPoint files with Node.js alone.
- An MCP server, `clara-office mcp`, with which Claude Code and other agents work on those files.
- Third-party notices, generated with each build. They cover the npm packages, the Rust crates and standard library, the fonts, and the code and data that GenOffice copied into its sources.
- Project documents, statement of modifications, and continuous integration.
