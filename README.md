# Parsely

Read articles one paragraph at a time with focused, distraction-free reading.

<p align="center">
  <a href="https://parsely.obasic.app/">
    <img src="public/icon/128.png" alt="Parsely" width="128" height="128">
  </a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/parsely/ackaeneemjkgbjpbmpogdbkpkfeobamj">
    <strong>Install for Chrome</strong>
  </a>
  &nbsp;|&nbsp;
  <a href="https://addons.mozilla.org/firefox/addon/parsely/">
    <strong>Install for Firefox</strong>
  </a>
  &nbsp;|&nbsp;
  <a href="https://chromewebstore.google.com/detail/parsely/ackaeneemjkgbjpbmpogdbkpkfeobamj">
    <strong>Install for Edge</strong>
  </a>
</p>

## Demo

<p align="center">
  <img src="public/parsely-demo.gif" alt="Parsely Demo" width="600">
</p>

## Features

- **Paragraph-by-paragraph reading** - Focus on one paragraph at a time
- **Distraction-free mode** - Clean reading interface without clutter
- **Reading progress** - Track your position in long articles
- **Keyboard shortcuts** - Navigate with arrow keys or spacebar
- **Works offline** - No account required, no data sent to servers

## Development

### Prerequisites

- Node.js 18+
- pnpm 12 or later

### Setup

```bash
# Install dependencies
pnpm install

# Start development server (Chrome)
pnpm dev

# Start development server (Firefox)
pnpm dev:firefox
```

### Build

```bash
# Build for Chrome
pnpm build

# Build for Firefox
pnpm build:firefox

# Create zip for store submission
pnpm zip
pnpm zip:firefox
```

### Testing

```bash
# Run tests
pnpm test

# Run tests with coverage
pnpm test:coverage
```

## Project Structure

```
src/
├── core/           # Core parsing and reading logic
├── components/     # UI components
├── features/       # Feature modules (analytics, etc.)
├── entrypoints/    # Extension entry points (popup, content scripts)
└── utils/          # Shared utilities
```

## Tech Stack

- [WXT](https://wxt.dev/) - Next-gen web extension framework
- [TypeScript](https://www.typescriptlang.org/)
- [Vite](https://vitejs.dev/)
- [@mozilla/readability](https://github.com/mozilla/readability) - Article extraction

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

[MIT](LICENSE)
