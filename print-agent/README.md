# CafeOS print agent

A tiny program for the counter PC. It fetches bills and kitchen tickets from CafeOS and prints them
on your thermal printer. It needs only [Node.js](https://nodejs.org) 18 or newer — nothing to `npm install`.

## Set up

1. In CafeOS open **Settings → Printers**, add the printer and press **Pair agent**. Copy the token.
2. Copy `agent.mjs` and `config.example.json` to a folder on the counter PC, and rename the example to `config.json`.
3. Set `server` to your CafeOS address, paste the token, and describe the printer:

| Printer | Entry |
| --- | --- |
| Network (LAN/Wi-Fi) | `"type": "lan", "host": "192.168.1.50", "port": 9100` |
| USB on Windows | Share the printer (Printer properties → Sharing), then `"type": "windows", "share": "\\localhost\SHARENAME"` |
| USB on Linux | `"type": "usb", "path": "/dev/usb/lp0"` |
| Testing | `"type": "file", "path": "out.bin"` |

4. Run `node agent.mjs`, then press **Test print** in CafeOS.

## Start with the PC

* **Windows:** Task Scheduler → Create task → trigger "At log on" → action `node C:\cafeos-agent\agent.mjs`.
* **Linux:** a systemd service with `ExecStart=/usr/bin/node /opt/cafeos-agent/agent.mjs` and `Restart=always`.

Thermal printers print English text only; `₹` appears as `Rs.`. Keep `config.json` private — the
token lets anyone holding it read that printer's bills.
