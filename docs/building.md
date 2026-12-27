# Build it yourself

Needs Node 24 and Rust 1.88 or later.

## Run from source

1. Clone the repository and open its folder in VS Code. Run `npm ci` and `npm ci --prefix webview-ui` there.
2. Press <kbd>F5</kbd> to build the local scanner and extension.
3. In the new window: <kbd>⌘⇧P</kbd> or <kbd>Ctrl+Shift+P</kbd> → **Port Harbour: Open in Editor**.

## Build and test

`npm test` needs Cargo and a build, so run these in order:

```sh
cargo build --locked --release --manifest-path rust/Cargo.toml
npm ci
npm ci --prefix webview-ui
npm run build
npm test
```

## Package

`npm run package` puts a VSIX for this computer into `dist/`. It takes the scanner from the release build above, so build that first. To package a cross-compiled scanner, run `npm run package:target -- <target>` after building its Rust target. The targets are `darwin-arm64`, `darwin-x64`, `linux-x64` and `win32-x64`.

Every package holds the notices and licence texts of the crates and npm packages in it, in `out/NOTICES.txt`, and those of Rust’s standard library, in `out/NOTICES-rust.html`. Packaging writes both, so it needs Cargo.

`.vscodeignore` names what goes into a package, and `npm test` fails if anything else would.

## The scanner in `bin/`

`bin/portharbour-darwin-arm64` is part of the repository. Packaging on a Mac with Apple silicon replaces it with your own build, which contains paths of your computer, and then `npm test` complains. `git checkout bin/portharbour-darwin-arm64` brings the old one back.

To renew it for a release, build it without those paths:

```sh
RUSTFLAGS="--remap-path-prefix=$HOME=/home" cargo build --locked --release --manifest-path rust/Cargo.toml
npm run stage:binary -- darwin-arm64
```
