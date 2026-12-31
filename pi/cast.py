"""Open a web page on a Chromecast, or on a TV with Google Cast built in.

  cast.py http://192.168.1.5:4317/?tv    put the page on the TV
  cast.py --if-idle http://...            the same, unless something else is on
  cast.py --if-gone http://...            the same, unless something else or DashCast itself is on
  cast.py --list                         show what is on the Wi-Fi, without touching it
  cast.py --stop                         take the page off the TV

CAST_NAME says which TV. It can be left out when there is only one.
The last line printed on failure is shown to the host in the game, so keep it readable.
"""
import os
import sys
import time

import pychromecast
from pychromecast.config import APP_BACKDROP, APP_DASHCAST
from pychromecast.controllers.dashcast import DashCastController


def pick(casts, name):
    """Never guess between two TVs: the wrong one may be in somebody's bedroom."""
    screens = [c for c in casts if c.cast_type == "cast"]  # not speakers or speaker groups
    if name:
        screens = [c for c in screens if c.name.casefold() == name.casefold()]
        if not screens:
            sys.exit(f'Can\'t find a TV called "{name}". Is it switched on?')
    if not screens:
        sys.exit("No Chromecast found on this Wi-Fi.")
    if len(screens) > 1:
        sys.exit("More than one TV found: " + ", ".join(c.name for c in screens) + ". Set CAST_NAME in tv.env.")
    return screens[0]


def is_free(cast):
    """Nobody has switched the TV off, changed its input or started something else."""
    status = cast.status
    if status.is_stand_by or status.is_active_input is False:
        return False
    return cast.app_id in (None, APP_BACKDROP, APP_DASHCAST)


def main(arg, only_if=None):
    casts, browser = pychromecast.get_chromecasts(timeout=10)
    try:
        if arg == "--list":
            for c in casts:
                print(f"{c.name}  ({c.model_name}, {c.cast_type})")
            return
        cast = pick(casts, os.environ.get("CAST_NAME", "").strip())
        cast.wait(timeout=10)
        if cast.status is None:
            sys.exit(f"{cast.name} isn't answering.")
        if arg == "--stop":
            if cast.app_id == APP_DASHCAST:  # leave anything else that is playing alone
                cast.quit_app()
            return
        if only_if and not is_free(cast):
            sys.exit(f"{cast.name} is showing something else.")
        if only_if == "--if-gone" and cast.app_id == APP_DASHCAST:
            # Our page may be loading or reconnecting, and starting DashCast again would kill it.
            sys.exit(f"{cast.name} is still opening the game.")
        if cast.app_id == APP_DASHCAST:
            # Still "running" but replaced by our page, so it would ignore a new address. Start it afresh.
            cast.quit_app()
            time.sleep(2)
        dash = DashCastController()
        cast.register_handler(dash)
        cast.start_app(APP_DASHCAST)
        # An address sent before DashCast is listening is lost, and the TV would stay on DashCast's own screen.
        for _ in range(20):
            if dash.namespace in cast.status.namespaces:
                break
            time.sleep(0.5)
        time.sleep(1)
        # force: replace DashCast's https page with ours. Inside its frame, an http page would be blocked.
        dash.load_url(arg, force=True)
        # Launching happens in the background. Nothing dependable comes back from the TV:
        # the game knows it worked when the page connects to it.
        time.sleep(12)
    except pychromecast.PyChromecastError as error:
        print(repr(error), file=sys.stderr)
        sys.exit("Couldn't connect to the TV. Is it switched on?")
    finally:
        browser.stop_discovery()


if __name__ == "__main__":
    args = sys.argv[1:]
    only_if = args.pop(0) if args[:1] in (["--if-idle"], ["--if-gone"]) else None
    if len(args) != 1 or not args[0].startswith(("http://", "https://", "--list", "--stop")):
        sys.exit(__doc__)
    main(args[0], only_if)
