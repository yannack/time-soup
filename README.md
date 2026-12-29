# Time Soup

An offline-first, bilingual (**FR / EN**) multi-phone party guessing game PWA hosted at `https://timesoup.brehon.fr`.

## Highlights

- **Bilingual FR / US Database:** ~1,500–2,000 curated real notable people & iconic fictional characters built from CC0 Wikidata + Wikimedia FR/EN pageviews, independently calibrated for France, the US, Shared FR+US (intersection), and Mixed FR+US (union), plus cumulative Kids / Family / Adults age tiers.
- **Zero-Backend QR Setup (`PeerJS`):** Scan a QR code from any phone to contribute custom names or deal suggestions from the built-in database—bowl remains strictly blind to everyone during setup.
- **Teams & Individual Ring Mode:** Organize players into 2+ team buckets, or play individual Ring Mode (`A→B, C→D, E→A, B→C, D→E`) where both actor and guesser earn points.
- **Single-Phone & Dual-Phone Play:** Play with one shared phone or pair a 2nd phone as the Actor's Prompter while the Main phone runs blind-safe Referee controls (`Got It`, `Pass`, `Foul`, flanking previous-card correction buttons, and selective `Miss → Got It` approval).
- **Tactile Print / Risograph PWA:** Self-hosted WOFF2 typography, vendored offline dependencies, auto-updating Service Worker, WakeLock, and synthesized Web Audio cues.

## Development

```bash
npm test            # Run frozen unit test suite (Node 24+)
npm run build       # Build self-contained dist/ and run offline asset audits
python3 scripts/build-db.py  # Rebuild CC0 Wikidata + Wikimedia name database
```

## License

GNU Affero General Public License v3.0 or later ([LICENSE](LICENSE)).
