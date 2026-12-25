<h1 align="center">Discord Chat Exporter</h1>
<p align="center">Save a Discord channel or direct message as HTML, Markdown, or JSON in Chrome or Helium.</p>

## Load the extension

Open `chrome://extensions` or `helium://extensions`, enable **Developer mode**, and click **Load unpacked**. Select the repository folder containing `manifest.json`. No build is required.

## Export a conversation

1. Open a channel or direct message on [discord.com](https://discord.com/) and click the extension icon.
2. Choose **HTML** for a printable transcript, **Markdown** for plain text, or **JSON** for Discord’s original message objects.
3. Leave both dates blank for the full conversation. To export one day, set **From** and **Through** to the same date.
4. Click **Export conversation** to download the file. **Cancel export** stops without saving a partial file.

Dates use your local time zone. HTML and Markdown show timestamps in UTC. HTML transcripts work offline and display message content as text. Attachments are links only and may expire.

The extension uses your current Discord session. See the [privacy policy](PRIVACY.md) for permissions and local data handling.
