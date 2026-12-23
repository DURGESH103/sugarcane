# SugarCane Connect weighbridge agent

A small service that runs on the PC next to the weighbridge indicator. It reads weights from the
indicator and sends them to SugarCane Connect over HTTPS. The browser never talks to the hardware.

```
indicator ──RS232 / USB-serial / TCP──► agent (this PC) ──HTTPS + device key──► SugarCane Connect API
```

## What it does

- Reads frames from the indicator and turns each one into a weight using the **frame pattern** set
  for that weighbridge on the Devices page. Nothing is assumed about an unknown indicator: without a
  pattern the agent does not read the device.
- Decides when the weight is **stable**: N consecutive readings within a tolerance, and the
  indicator's own stable flag when its frames carry one.
- Sends a reading when the weight or stability changes, and at least every 2 seconds.
- Keeps readings in a local SQLite file while the server is unreachable and sends them later. Each
  reading has its own id, so resending never creates duplicates.
- Reconnects to the indicator after a fault, waiting 1, 2, 4 … up to 30 seconds, and reports
  connects, disconnects and errors to the server's device log.
- Reloads the device configuration from the server every minute.

## Install (Windows weighbridge PC)

1. Install Python 3.11 or newer.
2. Copy this `weighbridge-agent` folder to the PC.
3. For serial or USB-serial indicators: `pip install pyserial`.
4. On the Devices page, choose the weighbridge, enter its connection settings and frame pattern from
   the indicator's manual, and **Issue agent key**. Copy the key (it is shown once).
5. Set the environment variables (System properties → Environment variables), not on the command
   line where other users could see the key:

   | Variable | Example |
   |---|---|
   | `WEIGHBRIDGE_AGENT_KEY` | `wbk_…` (from step 4) |
   | `WEIGHBRIDGE_API_URL` | `https://erp.example.in/api/v1` |
   | `WEIGHBRIDGE_QUEUE` | `C:\weighbridge-agent\queue.sqlite3` (optional) |

6. Run it: `python -m weighbridge_agent`. To start it with Windows, register that command as a
   service, for example with NSSM, or as a Task Scheduler task that runs at start-up.

The device page shows **Online** once the agent's heartbeat arrives. If the agent stops, the desk shows
"No signal from the weighbridge" and operators can fall back to manual entry, which is recorded as
manual with a reason.

## Simulator (testing and training only)

A device with connection type *Simulator* is read by a built-in pretend indicator. Give it a control
file and write the weight "on the scale" into it:

```
python -m weighbridge_agent --api-url http://127.0.0.1:8000/api/v1 --simulator-control scale.json
echo {"weight_kg": 24560} > scale.json     # vehicle drives on; the reading settles and turns stable
echo {"fail": true} > scale.json           # simulate a cable fault
```

Never use the simulator for real weighments.

## Manufacturer APIs

Every manufacturer's API is different, so this adapter is not guessed. It refuses to start until it
is implemented from the manufacturer's documentation (`weighbridge_agent/adapters/manufacturer_api.py`).

## Tests

```
python -m pytest
```

They need no hardware and no server: fake serial ports, a local TCP server and a fake API.
