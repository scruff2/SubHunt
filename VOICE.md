# The sonar operator's voice

The phrases in `public/sound/` were made with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0),
voice `am_michael`, speed 1.08, through the `kokoro-js` package. Nothing from Kokoro ships with the game.

| File | Phrase |
| --- | --- |
| `conn.mp3`, `none.mp3` | "Conn, Sonar." and "Conn, Sonar. No contact." |
| `n2.mp3`, `n3.mp3` | "Conn, Sonar. Two contacts." and "Conn, Sonar. Three contacts." |
| `b000.mp3` to `b359.mp3` | "Contact, bearing zero, four, five." with "niner" for nine |
| `r50.mp3` to `r600.mp3` | "Range: three hundred fifty meters." in steps of 50 |

A few bearings use a slower take or "fife" for five, where the first take was unclear. Each was trimmed, levelled and saved as 32 kbit/s mono MP3. The intercom effect is added in the browser
(`report` in `public/js/audio.js`), so a new voice only needs clean recordings with the same names.
