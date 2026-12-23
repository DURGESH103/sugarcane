"""Run the agent: ``python -m weighbridge_agent --api-url https://server/api/v1``.

The device key is read from the WEIGHBRIDGE_AGENT_KEY environment variable (never from the command
line, where other users of the PC could see it in the process list).
"""

import argparse
import logging
import os
import signal
from pathlib import Path

from .api import AgentApi
from .offline_queue import OfflineQueue
from .service import AgentService


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description="SugarCane Connect weighbridge agent")
    parser.add_argument("--api-url", default=os.environ.get("WEIGHBRIDGE_API_URL", ""), help="e.g. https://erp.example/api/v1")
    parser.add_argument(
        "--queue",
        default=os.environ.get("WEIGHBRIDGE_QUEUE", "weighbridge-queue.sqlite3"),
        help="Local file for readings waiting to be sent",
    )
    parser.add_argument(
        "--simulator-control", default=os.environ.get("WEIGHBRIDGE_SIMULATOR_CONTROL"), help="JSON file that drives the simulator"
    )
    parser.add_argument("--insecure", action="store_true", help="Do not verify the server's TLS certificate (lab use only)")
    parser.add_argument("--log-level", default=os.environ.get("WEIGHBRIDGE_LOG_LEVEL", "INFO"))
    args = parser.parse_args(argv)

    logging.basicConfig(level=args.log_level.upper(), format="%(asctime)s %(levelname)s %(message)s")
    if not args.api_url:
        parser.error("Give --api-url or set WEIGHBRIDGE_API_URL.")
    key = os.environ.get("WEIGHBRIDGE_AGENT_KEY", "")
    if not key:
        parser.error("Set WEIGHBRIDGE_AGENT_KEY to the key issued on the Devices page.")

    stop = {"now": False}

    def request_stop(*_):
        stop["now"] = True

    signal.signal(signal.SIGINT, request_stop)
    signal.signal(signal.SIGTERM, request_stop)

    service = AgentService(
        AgentApi(args.api_url, key, verify_tls=not args.insecure),
        OfflineQueue(Path(args.queue)),
        simulator_control=args.simulator_control,
    )
    service.run(lambda: stop["now"])


if __name__ == "__main__":
    main()
