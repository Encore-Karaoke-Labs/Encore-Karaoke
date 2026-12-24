<div align="center">
  <img alt="Encore Header" src="readme/header.png" style="border-radius: 15px; margin-bottom: 20px;" />

# Encore Karaoke Player

**Be the star that shines bright and experience ultimate Filipino-style videoke right on your PC and Mac!**

![Version badge](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fversioning.encorekaraoke.org%2FversionInfo&query=%24.number&prefix=v&label=version&color=%2389CFF0)
![Channel badge](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fversioning.encorekaraoke.org%2FversionInfo&query=%24.channel&label=channel&color=%23FFD700)

</div>

<div align="center">
  <img alt="Encore Header" src="readme/demo.png" style="border-radius: 15px; margin-bottom: 20px; margin-top: 20px;" />
  <strong>Encore Sessions as featured by <a href="https://twitch.tv/randsss">Randsss</a>, <a href="https://twitch.tv/raintrevil">RainTrevil</a> & <a href="https://twitch.tv/xdkurayami">XDKurayami</a>.</strong>
</div>

---

## Key Features

### Core Singing Experience

- **Real-Time Scoring**
  - With our **Forte Audio Engine** powered by the Web Audio API, Encore actively listens to your microphone.
  - Features live pitch tracking, real-time key-modulation detection, and a visual pitch guide overlay so you know exactly when to hit those high notes (only in Multiplex & MIDI tracks).
  - Scores your performance not just by pitch accuracy, but also rewards your expression and interpretation too!
- **Perfect Your Sound**
  - Encore features audio plugins that help you tune your sound.
- **Rhythm Switch**
  - Switch up the vibe of the whole song with Rhythm Switch!
- **Pitch & Latency Control**
  - Adjust pitch (transpose) and tempo on the fly.
  - Calibrate your microphone and signal chain's latency quickly.
- **Japanese & Korean Romanization**
  - Love singing K-pop but can't read the language? What about your favorite anime openings? Encore automatically generates romanized lyrics for Japanese and Korean in real time.
  - Also supports Furigana (Ruby text) for MIDI karaoke files.

### Social & Remote Karaoke

- **Encore Sessions (Virtual Karaoke Rooms)**
  - Sing with friends and family across the world with Encore Sessions!
  - Perfect for OFWs, LDRs, or remote karaoke hangouts with friends! See each other as if you're right next to them!
  - Queue, Cheer, and Chat in the room just like a real karaoke box.
  - Have fun with a sprinkle of competition with a score leaderboard!
  - Invite your friends without even having to send a link with Discord Game Invite support.
- **EnMoku! (Mobile Remote Control)**
  - No more passing a bulky songbook around! Just scan the QR code on the screen to connect your smartphone.
  - No additional app installs needed! EnMoku works straight in your web browser. (Chromium-based browsers (e.g., Chrome, Edge) and Firefox)
  - Queue tracks, send "Cheers", chat with the room, and turn your phone into a camera in a few taps!
  - Use your phone as a virtual shaker!
  - Works seamlessly on your local network, with a Cloud tunnel fallback for devices not on the same network.
- **Discord Rich Presence**
  - Automatically shows what you're singing on your Discord status.

### Media Support & Playback

- **Versatile Media Support (MVs & Multiplex)**
  - Supports MIDI karaoke (`.mid`, `.kar`) with SoundFont (`.sf2`, `.sf3` & `.dls`) playback.
  - Supports audio tracks (`.mp3`, `.wav`, `.m4a`, `.ogg`) paired with `.lrc` lyrics (including Enhanced LRC word timings) or CDG.
  - Supports high-quality MVs (Music Videos) (`.mp4`, `.mkv`, `.webm`, `.avi`).
  - Full support for **Multiplex tracks** (pan left/right to toggle the guide vocal).
- **Native YouTube Integration**
  - Don't have a song in your library? Search YouTube directly from the player or your phone and queue it up instantly.

### Recording, Streaming & Creator Tools

- **Instant Recording**
  - Record your best vocal performances directly to your hard drive with the press of a button.
- **Live Streaming with RTMP**
  - Live stream your karaoke sessions to your fans directly inside of Encore!
- **Built-in OBS Overlays**
  - Comes with a setlist overlay, so you don't have to alt-tab to update your queue!
  - Comes with a lyric overlay, so your viewers can sing along with you!
- **OBS Scene Automation**
  - Switch to different OBS scenes automatically as you go through your karaoke sessions.
- **Twitch Integration**
  - Link your Twitch channel to Encore and see chat messages fly through!
  - Live stream to Twitch directly inside of Encore.

---

# Getting Started

## Library Setup

> [!WARNING]
> Due to copyright restrictions, Encore does not come with a Library by default. Learn more on how you can make your own libraries below, or contact us at [sky@encorekaraoke.org](mailto:sky@encorekaraoke.org).

Encore automatically scans your local drives for a folder named **`EncoreLibrary`**. You can also use the Library Manager to import your library.

<div align="center">
  <img alt="Encore Library Manager" src="readme/library-manager.jpg" style="border-radius: 15px; margin-bottom: 20px; margin-top: 20px;" />
</div>

To build your library, structure your files like this:

```text
D:/EncoreLibrary/                                             # Should work for any folder
 ├── manifest.json                                            # Metadata and BGV (Background Video) configs
 ├── [Your Artist] - [Song].mp3                               # Audio file (Compatible with ID3 tags)
 ├── [Your Artist] - [Song].lrc/.mid                          # Matching LRC lyrics file (or MIDI guide)
 ├── [Your Artist] - [Song].cdg                               # or matching CDG file
 ├── [Your Artist] - [Song].mp4                               # Video files for MTV
 ├── [Your Artist] - [Song].mid/.kar                          # MIDI files
 ├── [Your Artist] - [Song].training.ogg                      # Lead vocals for MIDI files (OGG is recommended)
 └── [Your Artist] - [Song].chorus.ogg                        # Backing vocals for MIDI files (OGG is recommended)
```

_Note: For Multiplex tracks (where vocals are on one channel and instrumentals on the other), add `.multiplexed.` to the filename before the extension (e.g., `Song.multiplexed.mp3`)._

---

## Controls & Shortcuts

Encore can be fully controlled via a standard keyboard or through EnMoku.

| Key             | Action                                                     |
| :-------------- | :--------------------------------------------------------- |
| `0-9`           | Type song code to reserve/play                             |
| `Enter`         | Confirm reservation / Play highlighted song                |
| `Escape`        | Stop playback / Clear input / Go back                      |
| `Space`         | Pause playback                                             |
| `L`             | Open Lyric Customization menu                              |
| `Y`             | Open Search Menu (Local + YouTube)                         |
| `Q`             | Open Reservation List                                      |
| `M`             | Open Mixer (Adjust Mic & Music levels)                     |
| `R`             | Toggle recording (during playback) / View recordings       |
| `S`             | Open Encore Sessions menu                                  |
| `B`             | Open Broadcast menu                                        |
| `T`             | Chat (In a session)                                        |
| `C`             | Toggle Chorus on/off                                       |
| `- / =`         | Adjust volume                                              |
| `Shift + - / =` | Adjust mic monitoring volume                               |
| `Up / Down`     | Tranpose up/down (Playback) / Scroll song list (Main menu) |
| `Left / Right`  | Multiplex pan (Toggle guide vocal on/off)                  |
| `' / "`         | Change rhythm                                              |
| `Shift + ' / "` | Change drum kit                                            |
| `[ / ]`         | Cycle background videos (BGVs) / Video sync offset         |
| `F2`            | Enter Setup Mode (in main menu)                            |

---

## Configuration & Setup Mode

Pressing **`F2`** in the Main Menu will put you into **Setup Mode**. Setup Mode is a PIN-protected (default: `0000`) menu that allows you to:

- Change your target Library path.
- Select the specific Microphone (Input) and Speaker (Output) hardware.
- Change the SoundFont and MIDI device outputs
- Adjust Master Volume and Mic Latency overrides.
- Calibrate Video Sync offsets.
- Set a full-screen idle greeting message for your karaoke business.
- Change the Security PIN (Recommended).

---

## Development & Running Locally

### Installing

> [!NOTE]
> Versions **1.0.0 to 1.3.1** are supported on Windows. Versions **1.4.0** and above support Linux and versions **1.10** and above support MacOS.

Ready-to-use installers are available on the [Releases](https://github.com/Encore-Karaoke-Labs/Encore-Karaoke/releases) page.

### Building

1. **Clone the repository:**

   ```bash
   git clone https://github.com/Encore-Karaoke-Labs/Encore-Karaoke.git
   cd Encore-Karaoke
   ```

2. **Install dependencies:**

   ```bash
   npm i
   ```

3. **Run the app:**

   ```bash
   npm run start
   ```

4. **Build the app on your platform:**

   ```bash
   npm run make
   ```

_To run in full-screen Kiosk mode (which disables Windows Explorer that may improve performance), pass the `--kiosk` flag._

### Contributing

**Please refer to our [Contributing](CONTRIBUTING.md) document for more information about contributing.**

For the best experience contributing towards Encore, we recommend using [Visual Studio Code](https://code.visualstudio.com) with the Prettier extension.

---

# Credits & Acknowledgments

## Awesome libraries that make Encore possible

- **Underlying framework**: [Cherry Tree / Terebi](https://github.com/terebiorg/terebi)
- **Audio Playback**:
  - ID3 metadata support is powered by [jsmediatags](https://github.com/aadsm/jsmediatags).
  - MIDI playback is powered by [SpessaSynth](https://github.com/spessasus/SpessaSynth).
  - Pitch detection is handled by [Pitchy](https://github.com/ianprime0509/pitchy).
  - Key detection by [Meyda](https://meyda.js.org/).
- **Romanization**:
  - Japanese transliteration powered by [Kuroshiro](https://kuroshiro.org/).
  - Korean transliteration powered by [Aromanize](https://github.com/fujaru/aromanize-js/).
- **Discord RPC**: [discord-rpc](https://github.com/xhayper/discord-rpc).

## Cool people that made Encore great!

- **[Stariix](https://www.youtube.com/@Stariixy)**:
  - 3D BGV development
  - Voice provider for Encore's score sounds
  - Creator and designer behind Encore's mascots, Akiyama Hoshi & Kurayami Kai
- **[RJ Son](https://web.facebook.com/profile.php?id=100077032535557)**
  - Creator of the Hip-Hop and Dance rhythms in Encore's Rhythm Switch feature
  - Provides concept designs for Encore's next features
- **[No Kia](https://web.facebook.com/no.kia.677590)**
  - Remastered Encore Sessions sound effects
- **[MTSyntho](https://github.com/MTSyntho)**
  - Provided resources for Linux support
- **[prjoni99](https://github.com/prjoni99)**:
  - Provided resouces for Mac support
  - Indicated the app's first potential security flaws
- **[Spessasus](https://github.com/spessasus/)**:
  - Creator of SpessaSynth, the synthesizer that powers Encore
  - Has provided code suggestions & deeper insights to SpessaSynth
- **[Objecty](https://www.youtube.com/@objecty)**:
  - Designer behind Encore's format indicators
- **[Lap](https://github.com/ItsLap)** & **[Kat21](https://github.com/datkat21)**
  - Creators of the Cherry Tree core, the underlying framework running Encore
