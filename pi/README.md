# Krahoot on the Raspberry Pi and the TV

The Pi runs the game. Phones join over the home Wi-Fi. The TV shows the shared screen.

## On the night

1. On your phone, open the Pi's address (the TV shows it when no game is on) and press **Host a game**.
2. Press **Show on TV**, the screen icon at the top. It takes up to half a minute.
3. Guests scan the code on the TV. Press **Play too** if you are playing as well.
4. Pick **New Year** or **All topics**, then **Start game**.

You run the game from your phone. If it goes to sleep, open the page again and you are back in charge.
Late arrivals can join in the middle of a game with the address and PIN on the TV.

Everyone has to be on the home Wi-Fi: not mobile data, and not a guest network, which usually can't reach the Pi.

The TV counts down to midnight between games. It takes over the whole screen for the last minute, even during a game, so don't start a round after 11:55.

## If the TV doesn't work

- Chromecasts tend to close a page after about ten minutes. The Pi puts it back by itself in about half a minute.
- Press **Show on TV** again.
- In a hurry: plug a laptop into the TV, open the Pi's address with `/?tv` on the end, make it full screen and click once for sound.
  Have the HDMI cable ready.

## Setting it up

```bash
pi/deploy.sh
```

Run it again after any change, but not during a game: a restart ends the games.

`~/krahoot/tv.env` on the Pi says which TV to use. To see the names, without touching the TVs:

```bash
ssh pi '~/krahoot/.venv/bin/python ~/krahoot/pi/cast.py --list'
```

To take the game off the TV:

```bash
ssh pi 'set -a; . ~/krahoot/tv.env; ~/krahoot/.venv/bin/python ~/krahoot/pi/cast.py --stop'
```

To see what went wrong:

```bash
ssh pi journalctl --user -u krahoot -n 50
```
