# Krahoot on the Raspberry Pi and the TV

The Pi runs the game. Phones join over the home Wi-Fi, or from anywhere once that is set up. The TV shows the shared screen.

## On the night

1. Open the admin link on your phone. `pi/deploy.sh` prints it at the end.
2. Create a game and put it on the TV. That takes up to half a minute.
3. Guests scan the code on the TV. To play yourself, scan it too, in another tab.
4. Pick the questions and start. **Party mix** is the default.

Rounds move on by themselves ten seconds after the results, all the way to the podium. You can turn that off, or press next to go sooner.
Late arrivals can join in the middle of a game with the address and PIN on the TV.
If everyone leaves in the middle of a game, it goes back to the lobby.

A guest can also press **Host a game** and run one from their phone. While it is on the TV, the admin page controls it too. Once you start it, move it on or put it on the TV there, it is yours: the guest can keep playing, but no longer end it.

## How a round works

Everyone types something that fits the question. Rarer answers are worth more, up to 1000, but people who give the same answer split the points.
Punctuation and a leading "a", "the" or "my" don't matter. The last question counts double.

Party mix is mostly everyday questions (`fun.js`), with one or two about North Carolina (`carolina.js`) and a few from the other topics (`questions.js`).

## The admin page

It controls whichever game is on the TV: start, reveal, next, end, remove a player, change points, the TV's volume and a message across the TV.
It also lists typed answers that weren't on the list. Accept a good one, during the question or the results, and it counts as Rare.
It can also put the game on the TV and take it off again. After you take it off, it stays off until someone puts it back.

Anyone with the link has full control, so don't share it. The key is `ADMIN_KEY` in `~/krahoot/tv.env` on the Pi. For a new one, delete that line and run `pi/deploy.sh`.
Without a key the admin page is off.

## Joining without the Wi-Fi

Tailscale Funnel gives the Pi a public address, so guests can join on mobile data. Turn it on:

```bash
ssh pi 'sudo tailscale funnel --bg 4318'
```

The first time, it may print a link where you allow Funnel for your account. After the party, turn it off again:

```bash
ssh pi 'sudo tailscale funnel --https=443 off'
```

The code on the TV then points to the public address, on the Wi-Fi too. **If Funnel is off, that code doesn't work for anybody**, so turn off joining from outside on the admin page as well. The code goes back to the Wi-Fi address, and people who are already playing stay and can still reconnect.

People outside can only join a game, answer and leave. The admin page, hosting a game and the TV page only work on the Wi-Fi or over Tailscale.

To let someone else run games from anywhere, give them a key of their own: add `SHARED_ADMIN_KEY=` and a long random key (`openssl rand -hex 16`) to `~/krahoot/tv.env` and restart with `systemctl --user restart krahoot`. Their link is `https://<public address>/admin#<key>`. It can do everything the admin page can, so to take it back, delete the line and restart.
A phone that hosts a game has to stay on the Wi-Fi too. After too many wrong PINs, nobody new can join from outside for up to a minute.

The address is `PUBLIC_URL` in `~/krahoot/tv.env` on the Pi. `pi/deploy.sh` fills it in once. Leave it empty (`PUBLIC_URL=`) to never use this.
Without it, everyone has to be on the home Wi-Fi: not mobile data, and not a guest network, which usually can't reach the Pi.

The TV counts down to midnight between games. It takes over the whole screen for the last minute, even during a game, so don't start a round after 11:55.

## If the TV doesn't work

- Chromecasts tend to close a page after about ten minutes. The Pi puts it back by itself in about half a minute. If that fails, it tries again every half minute while a game is on.
- Put it on the TV again from the admin page.
- In a hurry: plug a laptop into the TV, open the Pi's address with `/?tv` on the end, make it full screen and click once for sound.
  Have the HDMI cable ready.

## Setting it up

```bash
pi/deploy.sh
```

Run it again after any change, but not during a game: a restart ends the games.

`~/krahoot/tv.env` on the Pi also says which TV to use. To see the names, without touching the TVs:

```bash
ssh pi '~/krahoot/.venv/bin/python ~/krahoot/pi/cast.py --list'
```

To take the game off the TV without the admin page:

```bash
ssh pi 'set -a; . ~/krahoot/tv.env; ~/krahoot/.venv/bin/python ~/krahoot/pi/cast.py --stop'
```

To see what went wrong:

```bash
ssh pi journalctl --user -u krahoot -n 50
```
