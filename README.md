<img src="./.github/logo.svg" width="100%" align="right">

# factorio-blueprint-editor (unmaintained)

[![Website](https://img.shields.io/website-up-down-brightgreen-red/https/fbe.teoxoy.com.svg?style=flat-square)](https://fbe.teoxoy.com)
[![Discord](https://img.shields.io/discord/540738973413408809.svg?style=flat-square&color=7289da&logo=discord&logoColor=white)](https://discord.gg/c5eXyBU)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-blue.svg?style=flat-square)](./CONTRIBUTING.md)
&nbsp;&nbsp;_Badges are clickable!_

A feature-rich [Factorio](https://www.factorio.com) Blueprint Editor. You can now edit your blueprints in the browser!

![Preview](./.github/preview.png)

Sample blueprint: https://fbe.teoxoy.com/?source=https://pastebin.com/uc4n81GP

Example blueprint book: https://fbe.teoxoy.com/?source=https://pastebin.com/Xp9u7NaA&index=1

# Features

- rendering and editing blueprints
- history (undo/redo)
- copy and delete selections
- import blueprints and books from multiple sources (direct bp string, pastebin, hastebin, gist, gitlab, factorioprints, factorio.school, google docs)
- generating blueprint images
- oil outpost generator
- customizable keybinds
- "creative" entities
- Factorio 2.0 blueprints: unknown/newer fields and entities never block loading and are kept on export
- rolling stock (locomotives, cargo/fluid/artillery wagons) rendered at their orientation
- read-only train schedule viewer (stations, wait conditions, interrupts): click a locomotive or wagon, or press `T`
- command line rendering (see below)

# Rendering from the command line

`npm run render` renders a blueprint string to a PNG with a headless Chromium. It starts FBE by
itself and serves the game data exported to `packages/exporter/data/output`, so nothing else has
to be running (run the exporter first, see [CONTRIBUTING](./CONTRIBUTING.md)).

```sh
npm run render -- my-blueprint.txt -o my-blueprint.png
# blueprint string from stdin, book index, train schedule screenshot and the re-exported string
cat book.txt | npm run render -- - -i 2 -o out.png --schedule schedule.png --export roundtrip.txt
```

Chromium is looked up in `--chromium <path>`, `$FBE_CHROMIUM`, then the browsers installed by
playwright (`npx playwright install chromium`). Use `--url` to render with an already running FBE
and `--help` for all options.

# Contributing

Check out [this readme](./CONTRIBUTING.md) if you are interested in contributing.

# Credits

Thanks to all contributors!

Thanks to everyone who submitted bugs and feature requests on github and doorbell.io!

Thanks to the factorio player GamesDan for reporting a lot of issues via doorbell!
