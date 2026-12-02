#!/usr/bin/env python3
"""Builds firebase/database.rules.json (the Realtime Database security rules for Playerr).

How identity works: each browser signs in to Firebase anonymously (auth.uid). After Sync sign-in,
playerrService gives the browser a secret account id (acc) and a public player id (pid).
  uidmap/<uid>  = acc   - written by the browser itself
  owners/<pid>  = acc   - claimed once, then only that account can write anything for that pid
OWN(x) below means "the signed-in browser belongs to the account that owns player id x".

Run:  python3 tools/build_rules.py   then paste firebase/database.rules.json into
Firebase console -> Realtime Database -> Rules -> Publish.
"""
import json, os

ME = "root.child('uidmap/' + auth.uid).val()"
LINKED = "auth != null && root.child('uidmap/' + auth.uid).exists()"
# "x != null" first: in Firebase rules, "'owners/' + null" is an ERROR, and an error fails the whole rule (even an
# "a || b" whose other side was true). That made kicking from public servers (no owner) "permission denied".
def OWN(pid): return f"({pid} != null && {LINKED} && root.child('owners/' + {pid}).val() === {ME})"
BY = "newData.child('by').val()"
ROOM_OWNER = lambda rid: OWN(f"root.child('rooms/' + {rid} + '/owner').val()")
SIGNED = "auth != null"
# servers (see js/core/servers.js). In presence rules $rid is the server key.
SRV = "root.child('servers/' + $rid)"
JOIN_OK = ("((" + SRV + ".child('locked').val() !== true) || (" + SRV + ".child('reconnect').val() !== false && " + SRV + ".child('members/' + $pid).exists()))"
           " && (!" + SRV + ".child('access').exists() || " + SRV + ".child('access').val() === 'public' || " + SRV + ".child('owner').val() === $pid"
           " || (" + SRV + ".child('access').val() === 'friends' && (" + SRV + ".child('friendsOf').val() === $pid || root.child('friends/' + " + SRV + ".child('friendsOf').val() + '/' + $pid).exists()))"
           " || (" + SRV + ".child('access').val() === 'invite' && " + SRV + ".child('invited/' + $pid).exists()))")
def _own_expr(x): return f"({x} != null && {LINKED} && root.child('owners/' + {x}).val() === {ME})"
SRV_OR_ROOM_OWNER = "(" + _own_expr(SRV + ".child('owner').val()") + " || (" + SRV + ".child('room').exists() && " + _own_expr("root.child('rooms/' + " + SRV + ".child('room').val() + '/owner').val()") + "))"
SRV_OR_ROOM_OWNER_K = SRV_OR_ROOM_OWNER     # same check, used under servers/$rid/kicked (+ moderators, added below)
NEW_OWNER = _own_expr("newData.parent().child('owner').val()")             # at servers/$rid/invited
NEW_OWNER2 = _own_expr("newData.parent().parent().child('owner').val()")    # at servers/$rid/invited/$pid
OWN_DATA_OWNER = _own_expr("data.child('owner').val()")
# ---------- coins (see js/core/wallet.js) ----------
SKIN_PRICES = {"gold_vanguard": 500, "shadow_ninja": 300, "angel": 750, "royal_riley": 600, "captain_vegas": 250,
               "lava_goblin": 400, "frost_bot": 350, "chrome_bot": 450, "astronaut": 650, "neon_jester": 300,
               # paid emotes (js/engine/character.js EMOTES with a price) are bought the same way
               "emote_cheer": 150, "emote_salute": 100, "emote_shrug": 100, "emote_flex": 200, "emote_dab": 250,
               # things for your house (js/core/home-catalog.js)
               "home_sofa_03": 150, "home_modern_arm_chair_01": 80, "home_mid_century_lounge_chair": 120, "home_modern_coffee_table_02": 60, "home_modern_wooden_cabinet": 120, "home_steel_frame_shelves_03": 90, "home_tvflat": 200, "home_gothicbed_01": 200, "home_vintage_day_bed": 80, "home_drawer_cabinet": 100, "home_wardrobe": 60, "home_ornate_mirror_01": 40, "home_island": 100, "home_round_wooden_table_01": 60, "home_woodenchair_01": 50, "home_bar_chair_round_01": 40, "home_chandelier_03": 250, "home_ceiling_fan": 60, "home_industrial_pipe_lamp": 30, "home_brass_vase_02": 30, "home_marble_bust_01": 120, "home_horse_statue_01": 40, "home_concrete_cat_statue": 30, "home_fancy_picture_frame_02": 60, "home_mantel_clock_01": 40, "home_vintage_grandfather_clock_01": 150, "home_fireplace": 180, "home_classic_laptop": 50, "home_gaming_console": 80, "home_boombox": 40, "home_dartboard": 20, "home_piano": 400, "home_pooltable": 300, "home_stone_fire_pit": 60, "home_hottub": 350, "home_cornersofa": 120, "home_loungepod": 110, "home_glasstable": 50, "home_nesttables": 40, "home_tvbig": 350, "home_soundbar": 40, "home_slats": 60, "home_flamewall": 200, "home_glowbed": 180, "home_nightcube": 30, "home_vanity": 80, "home_rail": 20, "home_hood": 40, "home_waterfall": 180, "home_marbletable": 160, "home_coffeemachine": 60, "home_winefridge": 90, "home_tub": 120, "home_shower": 90, "home_glowmirror": 50, "home_arclamp": 70, "home_ringlight": 90, "home_linear": 60, "home_hexlights": 100, "home_glowcube": 25, "home_olive": 50, "home_ringsculpture": 70, "home_aquarium": 260, "home_robovac": 60, "home_gamingdesk": 280, "home_gamingchair": 60, "home_arcade": 220, "home_treadmill": 140, "home_towerspeaker": 70, "home_pingpong": 150, "home_toolchest": 50, "home_tyrerack": 40, "home_workbench": 60, "home_ebike": 120, "home_firetable": 130, "home_bbq": 140, "home_parasol": 50, "home_daybed": 160,
               # houses and surroundings (js/worlds/homes.js)
               "house_pavilion": 500, "house_skyline": 500, "house_lodge": 500, "house_loft": 500, "henv_forest": 50, "henv_autumn": 50, "henv_blossom": 50, "henv_tropic": 50, "henv_winter": 50, "henv_night": 50,
               "pet_caterpillar": 100, "pet_pig": 150, "pet_cow": 150, "pet_hog": 200, "pet_beaver": 200, "pet_crab": 200, "pet_dog": 250, "pet_cat": 250, "pet_bee": 250, "pet_fox": 300, "pet_penguin": 300, "pet_koala": 300, "pet_deer": 300, "pet_fish": 300, "pet_monkey": 350, "pet_parrot": 350, "pet_panda": 400, "pet_giraffe": 400, "pet_elephant": 450, "pet_polar": 450, "pet_lion": 500, "pet_tiger": 500}
def N(k): return f"newData.child('{k}').val()"
def D(k): return f"data.child('{k}').val()"
RN = "newData.parent().parent()"                         # the whole database after the write (from wallet/$pid)
SAME_TIMES = f"{N('earnAt')} === {D('earnAt')} && {N('dailyAt')} === {D('dailyAt')}"
SAME_LAST = f"{N('last/at')} === {D('last/at')}"
SAME_SALE = f"{N('sale/at')} === {D('sale/at')}"
SAME_CLAW = f"{N('claw/at')} === {D('claw/at')}"
LAST_KEY = f"{N('last/rid')} + '~' + {N('last/pass')}"
W_CREATE = f"({OWN('$pid')} && !data.exists() && {N('bal')} === 100 && !newData.child('earnAt').exists() && !newData.child('dailyAt').exists() && !newData.child('last').exists())"
W_EARN = f"({OWN('$pid')} && data.exists() && {N('bal')} === {D('bal')} + 5 && {N('earnAt')} === now && (!data.child('earnAt').exists() || {D('earnAt')} < now - 110000) && {N('dailyAt')} === {D('dailyAt')} && {SAME_LAST})"
# these players can claim the daily bonus whenever they like (no 20-hour wait)
NO_DAILY_WAIT_PIDS = ["exvq2i2ucwt7h4w2"]  # sync
NO_DAILY_WAIT = "(" + " || ".join("$pid === '" + p + "'" for p in NO_DAILY_WAIT_PIDS) + ")"
W_DAILY = f"({OWN('$pid')} && data.exists() && {N('bal')} === {D('bal')} + 50 && {N('dailyAt')} === now && (!data.child('dailyAt').exists() || {D('dailyAt')} < now - 72000000 || {NO_DAILY_WAIT}) && {N('earnAt')} === {D('earnAt')} && {SAME_LAST})"
W_SHOP = (f"({OWN('$pid')} && data.exists() && {N('last/kind')} === 'shop' && {N('last/at')} === now && {N('bal')} === {D('bal')} - {N('last/price')} && {N('bal')} >= 0 && {SAME_TIMES}"
          f" && {RN}.child('ownedAvatars/' + $pid + '/' + {N('last/item')}).val() === true && !root.child('ownedAvatars/' + $pid + '/' + {N('last/item')}).exists())")
PASS = f"root.child('passes/' + {N('last/rid')} + '/' + {N('last/pass')})"
CREATOR = f"root.child('rooms/' + {N('last/rid')} + '/owner').val()"
W_BUY = (f"({OWN('$pid')} && data.exists() && {N('last/kind')} === 'buy' && {N('last/at')} === now && {N('bal')} === {D('bal')} - {N('last/price')} && {N('bal')} >= 0 && {SAME_TIMES}"
         f" && {PASS}.child('price').val() === {N('last/price')} && {PASS}.child('removed').val() !== true"
         f" && {RN}.child('owned/' + $pid + '/' + {LAST_KEY} + '/at').val() === now && !root.child('owned/' + $pid + '/' + {LAST_KEY}).exists()"
         f" && {CREATOR} !== $pid && {RN}.child('wallet/' + {CREATOR} + '/sale/at').val() === now)")
SB = N('sale/buyer')
SALE_OK = (f"{N('sale/at')} === now && root.child('rooms/' + {N('sale/rid')} + '/owner').val() === $pid && {OWN(SB)}"
           f" && {RN}.child('wallet/' + {SB} + '/last/kind').val() === 'buy' && {RN}.child('wallet/' + {SB} + '/last/at').val() === now"
           f" && {RN}.child('wallet/' + {SB} + '/last/price').val() === {N('sale/price')} && {RN}.child('wallet/' + {SB} + '/last/rid').val() === {N('sale/rid')} && {RN}.child('wallet/' + {SB} + '/last/pass').val() === {N('sale/pass')}")
W_CREDIT = f"(data.exists() && {SALE_OK} && {N('bal')} === {D('bal')} + {N('sale/price')} / 10 * 9 && {SAME_TIMES} && {SAME_LAST} && {SAME_CLAW})"
W_CREDIT_NEW = f"(!data.exists() && {SALE_OK} && {N('bal')} === 100 + {N('sale/price')} / 10 * 9 && !newData.child('earnAt').exists() && !newData.child('dailyAt').exists() && !newData.child('last').exists())"
OWNED = f"root.child('owned/' + $pid + '/' + {LAST_KEY})"
W_REFUND = (f"({OWN('$pid')} && data.exists() && {N('last/kind')} === 'refund' && {N('last/at')} === now && {SAME_TIMES}"
            f" && {OWNED}.child('price').val() === {N('last/price')} && {OWNED}.child('price').val() > 500 && {OWNED}.child('at').val() > now - 2592000000 && {OWNED}.child('refunded').val() !== true"
            f" && {RN}.child('owned/' + $pid + '/' + {LAST_KEY} + '/refunded').val() === true && {N('bal')} === {D('bal')} + {N('last/price')}"
            f" && (!root.child('rooms/' + {N('last/rid')}).exists() || root.child('rooms/' + {N('last/rid')} + '/public').val() === false || !{PASS}.exists() || {PASS}.child('removed').val() === true)"
            f" && {RN}.child('wallet/' + {OWNED}.child('creator').val() + '/claw/at').val() === now)")
CB = N('claw/buyer')
W_CLAW = (f"(data.exists() && {N('claw/at')} === now && {OWN(CB)} && root.child('owned/' + {CB} + '/' + {N('claw/rid')} + '~' + {N('claw/pass')} + '/creator').val() === $pid"
          f" && {N('bal')} === {D('bal')} - {N('claw/price')} / 10 * 9 && {RN}.child('wallet/' + {CB} + '/last/kind').val() === 'refund' && {RN}.child('wallet/' + {CB} + '/last/at').val() === now"
          f" && {RN}.child('wallet/' + {CB} + '/last/price').val() === {N('claw/price')} && {SAME_TIMES} && {SAME_LAST} && {SAME_SALE})")
# gifting: the sender keeps at least 100 (the starter coins can never be gifted); the receiver gets exactly that
GT = N('last/to')
W_GIFT = (f"({OWN('$pid')} && data.exists() && {N('last/kind')} === 'gift' && {N('last/at')} === now && {SAME_TIMES}"
          f" && {N('last/price')} > 0 && {N('last/price')} <= 100000 && {N('last/price')} % 1 === 0 && {N('bal')} === {D('bal')} - {N('last/price')} && {N('bal')} >= 100"
          f" && {GT} != null && {GT} !== $pid && {RN}.child('wallet/' + {GT} + '/gift/at').val() === now && {RN}.child('wallet/' + {GT} + '/gift/from').val() === $pid"
          f" && {RN}.child('wallet/' + {GT} + '/gift/price').val() === {N('last/price')})")
GF = N('gift/from')
W_GIFT_IN = (f"(data.exists() && {N('gift/at')} === now && {GF} != null && {GF} !== $pid && {OWN(GF)}"
             f" && {RN}.child('wallet/' + {GF} + '/last/kind').val() === 'gift' && {RN}.child('wallet/' + {GF} + '/last/at').val() === now"
             f" && {RN}.child('wallet/' + {GF} + '/last/to').val() === $pid && {RN}.child('wallet/' + {GF} + '/last/price').val() === {N('gift/price')}"
             f" && {N('bal')} === {D('bal')} + {N('gift/price')} && {SAME_TIMES} && {SAME_LAST} && {SAME_SALE} && {SAME_CLAW})")
# daily tasks (js/core/daily.js): wallet/tk = { day, id, at, sum, done }. e_ = 40, m_ = 60, h_ = 100 coins; each once a day, 500 a day at most,
# and only for someone Playerr has paid for playing in the last 20 minutes. No other change may touch tk.
DAY = "((now - now % 86400000) / 86400000)"
SAMEDAY = f"{D('tk/day')} === {DAY}"
TPAY = f"({N('tk/id')}.beginsWith('e_') ? 40 : {N('tk/id')}.beginsWith('m_') ? 60 : 100)"
TDONE = f"'tk/done/' + {N('tk/id')}"
W_TASK = (f"({OWN('$pid')} && data.exists() && {N('tk/at')} === now && {N('tk/day')} === {DAY} && {N('tk/id')}.matches(/^[emh]_[a-z]{{2,12}}$/) && {N('bal')} === {D('bal')} + {TPAY}"
          f" && {N('tk/sum')} === ({SAMEDAY} ? {D('tk/sum')} : 0) + {TPAY} && {N('tk/sum')} <= 500 && newData.child({TDONE}).val() === true && (!({SAMEDAY}) || !data.child({TDONE}).exists())"
          f" && (!data.child('tk/at').exists() || {D('tk/at')} < now - 18000) && data.child('earnAt').exists() && {D('earnAt')} > now - 1200000 && {SAME_TIMES} && {SAME_LAST} && {SAME_SALE} && {SAME_CLAW})")
SAME_TK = f"{N('tk/at')} === {D('tk/at')} && {N('tk/sum')} === {D('tk/sum')} && {N('tk/day')} === {D('tk/day')}"
WALLET_WRITE = f"({SAME_TK} && (" + " || ".join([W_CREATE, W_EARN, W_DAILY, W_SHOP, W_BUY, W_CREDIT, W_CREDIT_NEW, W_REFUND, W_CLAW, W_GIFT, W_GIFT_IN]) + f")) || {W_TASK}"
RN3 = "newData.parent().parent().parent()"               # the whole database after the write (from x/$pid/$item)
def SKIN_RULE(item, price): return {".write": f"{OWN('$pid')} && !data.exists() && newData.val() === true && {RN3}.child('wallet/' + $pid + '/last/kind').val() === 'shop' && {RN3}.child('wallet/' + $pid + '/last/item').val() === '{item}' && {RN3}.child('wallet/' + $pid + '/last/price').val() === {price} && {RN3}.child('wallet/' + $pid + '/last/at').val() === now"}
OWNED_NEW = (f"!data.exists() && {N('at')} === now && {RN3}.child('wallet/' + $pid + '/last/kind').val() === 'buy' && {RN3}.child('wallet/' + $pid + '/last/at').val() === now"
             f" && {N('price')} === {RN3}.child('wallet/' + $pid + '/last/price').val() && {N('rid')} + '~' + {N('pass')} === $k && {N('creator')} === root.child('rooms/' + {N('rid')} + '/owner').val()")
OWNED_REFUND = (f"data.exists() && {N('refunded')} === true && {D('refunded')} !== true && {N('price')} === {D('price')} && {N('at')} === {D('at')} && {N('creator')} === {D('creator')} && {N('rid')} === {D('rid')} && {N('pass')} === {D('pass')}"
                f" && {RN3}.child('wallet/' + $pid + '/last/kind').val() === 'refund' && {RN3}.child('wallet/' + $pid + '/last/at').val() === now")
# Team Create: the room's owner or a collaborator
def EDITOR(p): return f"(root.child('rooms/' + $rid + '/owner').val() === {p} || root.child('roomCollab/' + $rid + '/' + {p}).exists())"
ROOM_OWNER_HERE = _own_expr("root.child('rooms/' + $rid + '/owner').val()")
# moderators (sync) and bans: bans/<pid>/until is a time in ms (permanent = far in the future)
ADMIN_PIDS = ["exvq2i2ucwt7h4w2"]
ADMIN = "(" + " || ".join(_own_expr("'" + p + "'") for p in ADMIN_PIDS) + ")"
# (a missing ban must count as "not banned": comparing a missing value with now is an error in rules = deny)
def NOT_BANNED(pid): return f"({pid} == null || !root.child('bans/' + {pid}).exists() || root.child('bans/' + {pid} + '/until').val() < now)"
OWN_BY_NEW = _own_expr("newData.child('by').val()")
OWN_BY_OLD = _own_expr("data.child('by').val()")
OWNER_OR_OPEN = f"{LINKED} && (!newData.parent().child('owner').exists() || " + _own_expr("newData.parent().child('owner').val()") + ")"
# Usernames no one can take (lowercase). "sync" is deliberately not here — it already belongs to the owner.
# a stream can only come from a public Playerr world or a public room, from a server that isn't private (not a test)
STREAM_OK = ("(newData.child('rk').val().beginsWith('w_') || (root.child('rooms/' + newData.child('rk').val()).exists() && root.child('rooms/' + newData.child('rk').val() + '/public').val() !== false))"
             " && !newData.child('rk').val().beginsWith('test_') && root.child('servers/' + newData.child('sk').val() + '/private').val() !== true")
RESERVED = ["playerr", "playerrofficial", "official", "admin", "administrator", "moderator", "mod", "staff", "support", "help",
            "dash", "system", "root", "owner", "security", "team", "playerr_team", "playerrstaff", "playerr_support"]

# who gets into a room or house that isn't public (js/core/access.js): friends (this browser's player is on the owner's
# friends list), or a link (this browser has shown the owner's current secret key). Every path is checked to exist first.
def FRIEND_OF(pid): return f"(root.child('pidOf/' + auth.uid).exists() && root.child('friends/' + {pid} + '/' + root.child('pidOf/' + auth.uid).val()).exists())"
def HAS_LINK(i): return f"(root.child('linkKey/' + {i}).exists() && root.child('linkIn/' + {i} + '/' + auth.uid).val() === root.child('linkKey/' + {i}).val())"
ROOMV = "root.child('rooms/' + $rid)"
LINK_OWNER = "(($id.beginsWith('h_') && " + OWN("$id.replace('h_', '')") + ") || (!$id.beginsWith('h_') && " + ROOM_OWNER("$id") + "))"
# house parties: what's on (shared by houses/<owner>/party and the public list), and a place in the world or on a yacht
PARTY_INFO = {"n": {".validate": "newData.isString() && newData.val().length <= 20"}, "h": {".validate": "newData.isString() && newData.val().matches(/^[a-z]{1,20}$/)"}, "act": {".validate": "newData.isString() && newData.val().matches(/^(dj|swim|chill|yacht|movie|fireworks)$/)"}, "at": {".validate": "newData.isNumber() && newData.val() <= now + 10000"}, "s": {".validate": "newData.isString() && newData.val().length <= 40"}}
PLACE = {**{k: {".validate": "newData.isNumber() && newData.val() > -5000 && newData.val() < 5000"} for k in ("x", "y", "z", "yaw")}, "on": {".validate": "newData.isString() && newData.val().length <= 30"}}
rules = {
  "rules": {
    ".read": False, ".write": False,
    "uidmap": {"$uid": {
      ".read": "auth != null && auth.uid === $uid",
      ".write": "auth != null && auth.uid === $uid",
      ".validate": "newData.isString() && newData.val().matches(/^[a-f0-9]{32}$/)"}},
    "owners": {"$pid": {
      ".read": False,
      ".write": f"{LINKED} && ((newData.exists() && newData.val() === {ME} && (!data.exists() || data.val() === newData.val())) || (!newData.exists() && data.val() === {ME}))",
      ".validate": "$pid.matches(/^[a-z0-9]{16}$/)"}},
    "users": {"$acc": {
      ".read": f"auth != null && {ME} === $acc",
      ".write": f"auth != null && {ME} === $acc"}},
    "profiles": {".read": SIGNED, ".indexOn": ["usernameLower"], "$pid": {
      ".write": OWN("$pid"),
      "username": {".validate": "newData.isString() && newData.val().matches(/^[A-Za-z0-9_]{3,20}$/) && newData.parent().parent().parent().child('usernames').child(newData.val().toLowerCase()).val() === $pid"},
      "usernameLower": {".validate": "newData.isString() && newData.val() === newData.parent().child('username').val().toLowerCase()"},
      "deactivated": {".validate": "newData.isBoolean()"}}},
    "usernames": {".read": SIGNED, "$name": {
      ".write": f"{LINKED} && ((newData.exists() && (!data.exists() || data.val() === newData.val()) && root.child('owners/' + newData.val()).val() === {ME}) || (!newData.exists() && data.exists() && root.child('owners/' + data.val()).val() === {ME}))",
      # reserved names nobody can claim (edit RESERVED at the top of this file)
      ".validate": "$name.matches(/^[a-z0-9_]{3,20}$/) && newData.isString() && !$name.matches(/^(" + "|".join(RESERVED) + ")$/)"}},
    "status": {".read": SIGNED, "$pid": {".write": OWN("$pid")}},
    "rooms": {".read": SIGNED, ".indexOn": ["nameLower", "visits", "createdAt", "owner"], "$rid": {
      ".write": f"({LINKED} && ((!data.exists() && root.child('owners/' + newData.child('owner').val()).val() === {ME}) || (data.exists() && root.child('owners/' + data.child('owner').val()).val() === {ME})) && " + NOT_BANNED("newData.child('owner').val()") + ") || (data.exists() && newData.exists() && newData.child('owner').val() === data.child('owner').val() && root.child('roomCollab/' + $rid + '/' + newData.child('editor').val()).exists() && " + OWN("newData.child('editor').val()") + " && " + NOT_BANNED("newData.child('editor').val()") + ")",
      ".validate": "(!data.exists() || newData.child('owner').val() === data.child('owner').val()) && (newData.child('modHidden').val() === data.child('modHidden').val() || " + ADMIN + ") && (!data.exists() || (newData.child('public').val() === data.child('public').val() && newData.child('access').val() === data.child('access').val()) || " + OWN("data.child('owner').val()") + ")",
      "access": {".validate": "newData.isString() && newData.val().matches(/^(public|link|friends|private)$/)"},
      "name": {".validate": "newData.isString() && newData.val().length >= 1 && newData.val().length <= 50"},
      "desc": {".validate": "newData.isString() && newData.val().length <= 1000"},
      "thumb": {".validate": "newData.isString() && newData.val().length < 160000"},
      "modHidden": {".write": ADMIN, ".validate": "newData.val() === true"},
      "visits": {".write": SIGNED, ".validate": "newData.isNumber() && ((!data.exists() && (newData.val() === 0 || newData.val() === 1)) || newData.val() === data.val() + 1)"},
      "likes": {".write": SIGNED, ".validate": "newData.isNumber() && newData.val() >= 0 && ((!data.exists() && newData.val() <= 1) || newData.val() === data.val() + 1 || newData.val() === data.val() - 1)"}}},
    "roomData": {"$rid": {
      ".read": f"auth != null && (root.child('rooms/' + $rid + '/public').val() !== false || {ROOM_OWNER('$rid')} || (root.child('pidOf/' + auth.uid).exists() && root.child('roomCollab/' + $rid + '/' + root.child('pidOf/' + auth.uid).val()).exists())"
               f" || ({ROOMV}.child('access').val() === 'link' && {HAS_LINK('$rid')}) || ({ROOMV}.child('access').val() === 'friends' && {FRIEND_OF(ROOMV + chr(46) + 'child(' + chr(39) + 'owner' + chr(39) + ').val()')}))",
      ".write": f"({LINKED} && ((!data.exists() && root.child('owners/' + newData.child('owner').val()).val() === {ME}) || (data.exists() && root.child('owners/' + data.child('owner').val()).val() === {ME}))) || (data.exists() && newData.exists() && newData.child('owner').val() === data.child('owner').val() && root.child('roomCollab/' + $rid + '/' + newData.child('editor').val()).exists() && " + OWN("newData.child('editor').val()") + ")",
      ".validate": "newData.child('json').isString() && newData.child('json').val().length < 2500000 && newData.child('script').isString() && newData.child('script').val().length < 100000"}},
    "roomLikes": {"$rid": {"$pid": {".read": SIGNED, ".write": OWN("$pid"), ".validate": "newData.val() === true"}}},
    "roomPhotos": {"$rid": {
      ".read": SIGNED,
      ".write": f"!newData.exists() && {ROOM_OWNER('$rid')}",
      "$photo": {
        # only the room's owner adds photos (they're the room's slideshow); the uploader or the owner can remove one
        ".write": f"{LINKED} && ((!data.exists() && newData.exists() && root.child('owners/' + newData.child('by').val()).val() === {ME} && {ROOM_OWNER('$rid')}) || (data.exists() && !newData.exists() && (root.child('owners/' + data.child('by').val()).val() === {ME} || {ROOM_OWNER('$rid')})))",
        ".validate": "newData.child('data').isString() && newData.child('data').val().beginsWith('data:image/jpeg') && newData.child('data').val().length < 420000 && newData.child('at').isNumber()"}}},
    # presence/<server>/<player>. Joining a server is checked here: not kicked, not locked (a game in progress —
    # except players who were already in, if the server allows reconnecting), and the access setting
    # (public / the owner's friends / invited people). The server or room owner can remove anyone.
    "presence": {"$rid": {".read": SIGNED, "$pid": {
      ".write": f"({OWN('$pid')} && (!newData.exists() || ({NOT_BANNED('$pid')} && !{SRV}.child('kicked/' + $pid).exists() && (data.exists() || {JOIN_OK})))) || (!newData.exists() && ({SRV_OR_ROOM_OWNER} || {ADMIN}))",
      ".validate": "newData.child('n').isString() && newData.child('n').val().length <= 20"}}},
    "servers": {".read": SIGNED, ".indexOn": ["room", "owner"], "$rid": {
      # delete a server: its owner, or anyone once a public server has sat idle for 15 minutes
      ".write": f"{LINKED} && !newData.exists() && ({OWN_DATA_OWNER} || (!data.child('owner').exists() && data.child('t').val() < now - 900000))",
      "room": {".write": f"{LINKED} && !data.exists()", ".validate": "newData.isString() && newData.val().length <= 40"},
      "owner": {".write": f"!data.exists() && {OWN('newData.val()')}"},
      "private": {".write": f"{LINKED} && !data.exists()", ".validate": "newData.isBoolean()"},
      "name": {".write": OWNER_OR_OPEN, ".validate": "newData.isString() && newData.val().length <= 40"},
      "access": {".write": OWNER_OR_OPEN, ".validate": "newData.isString() && newData.val().matches(/^(public|friends|invite)$/)"},
      "friendsOf": {".write": OWNER_OR_OPEN, ".validate": "newData.isString() && newData.val().length <= 20"},
      "invited": {".write": NEW_OWNER, "$pid": {".write": NEW_OWNER2, ".validate": "newData.val() === true"}},
      "locked": {".write": LINKED, ".validate": "newData.isBoolean()"},
      "reconnect": {".write": LINKED, ".validate": "newData.isBoolean()"},
      "at": {".write": f"{LINKED} && !data.exists()", ".validate": "newData.isNumber()"},
      "t": {".write": LINKED, ".validate": "newData.isNumber()"},
      "members": {"$pid": {".write": OWN("$pid"), ".validate": "newData.val() === true"}},
      "kicked": {"$pid": {".write": f"{SRV_OR_ROOM_OWNER_K} || {ADMIN}", ".validate": "newData.val() === true"}},
      # room scripts: shared state (JSON text) and events
      "state": {"$k": {".write": LINKED, ".validate": "newData.isString() && newData.val().length < 4000"}},
      "ev": {"$e": {".write": f"{LINKED} && (!data.exists() || !newData.exists())", ".validate": "newData.child('at').isNumber() && newData.child('d').isString() && newData.child('d').val().length <= 2000"}},
      "$other": {".validate": False}}},
    # "X invited you to Y": the sender writes it, the receiver (or sender) removes it
    "invites": {"$to": {".read": OWN("$to"), "$id": {
      ".write": f"{LINKED} && ((!data.exists() && newData.exists() && {OWN_BY_NEW}) || (data.exists() && !newData.exists() && ({OWN('$to')} || {OWN_BY_OLD})))",
      ".validate": "newData.child('at').isNumber() && newData.child('link').isString() && (newData.child('link').val().beginsWith('/play.html?') || newData.child('link').val().beginsWith('/index.html?party=')) && newData.child('link').val().length < 200 && newData.child('title').isString() && newData.child('title').val().length <= 60"}}},
    "chat": {"$rid": {
      ".read": SIGNED,
      ".write": f"!newData.exists() && {ROOM_OWNER('$rid')}",
      "$msg": {
        ".write": "(!data.exists() && newData.exists() && " + OWN("newData.child('by').val()") + " && " + NOT_BANNED("newData.child('by').val()") + ") || (data.exists() && !newData.exists() && " + ADMIN + ")",
        ".validate": "newData.child('text').isString() && newData.child('text').val().length >= 1 && newData.child('text').val().length <= 200 && newData.child('at').isNumber()"}}},
    "friendReqs": {"$to": {
      ".read": OWN("$to"),
      ".write": f"!newData.exists() && {OWN('$to')}",
      "$from": {
        ".read": OWN("$from"),
        ".write": f"{LINKED} && ((!data.exists() && newData.exists() && {OWN('$from')} && $from !== $to && root.child('profiles/' + $to + '/prefs/friendReqs').val() !== 'nobody' && !root.child('friends/' + $to + '/' + $from).exists()) || (!newData.exists() && ({OWN('$to')} || {OWN('$from')})))"}}},
    # shared cars: anyone signed in can drive / ride (seats are claimed with a transaction in the game)
    "vehicles": {"$rid": {".read": SIGNED, "$car": {".write": LINKED, ".validate": "newData.hasChildren(['t'])"}}},
    # houses (js/pages/play.js ?house=): the owner writes it; others may look at it depending on who it's open to
    "houses": {"$pid": {
      ".read": f"{OWN('$pid')} || (auth != null && (data.child('access').val() === 'public' || (data.child('access').val() === 'link' && {HAS_LINK(chr(39) + 'h_' + chr(39) + ' + $pid')}) || ((data.child('access').val() === 'friends' || !data.child('access').exists()) && {FRIEND_OF('$pid')})))",
      ".write": OWN("$pid"),
      "d": {".validate": "newData.isString() && newData.val().length < 250000"}, "access": {".validate": "newData.isString() && newData.val().matches(/^(public|link|friends|private)$/)"},
      "n": {".validate": "newData.isString() && newData.val().length <= 20"}, "name": {".validate": "newData.isString() && newData.val().length <= 40"}, "t": {".validate": "newData.isNumber()"},
      # the party that's on (js/engine/house-party.js) and the last "teleport everyone to you"
      "party": {".validate": "newData.hasChildren(['n', 'act', 'at'])", **PARTY_INFO, "song": {".validate": "newData.isString() && newData.val().matches(/^[a-z]{0,12}$/)"}, "songAt": {".validate": "newData.isNumber()"}, "night": {".validate": "newData.isBoolean()"}, **PLACE, "$other": {".validate": False}},
      "tp": {".validate": "newData.hasChildren(['at', 'x', 'y', 'z'])", "at": {".validate": "newData.isNumber() && newData.val() <= now + 10000"}, "s": {".validate": "newData.isString() && newData.val().length <= 40"}, "r": {".validate": "newData.isNumber() && newData.val() > 0 && newData.val() <= 6"}, "w": {".validate": "newData.isBoolean()"}, **PLACE, "$other": {".validate": False}},
      "$other": {".validate": False}}},
    # house parties at public houses, for the home page: only the owner can list their own, and only while the house is public
    "houseParties": {".read": SIGNED, "$pid": {
      ".write": f"{OWN('$pid')} && (!newData.exists() || root.child('houses/' + $pid + '/access').val() === 'public')",
      ".validate": "newData.hasChildren(['n', 'act', 'at'])", **PARTY_INFO, "$other": {".validate": False}}},
    # secret links: only the owner can read the key; a browser can only hand in the right one (so it can't be guessed or listed)
    "linkKey": {"$id": {".read": LINK_OWNER, ".write": LINK_OWNER, ".validate": "newData.isString() && newData.val().matches(/^[a-z0-9]{16,40}$/)"}},
    "linkIn": {"$id": {"$uid": {".read": "auth != null && auth.uid === $uid", ".write": "auth != null && auth.uid === $uid && (!newData.exists() || newData.val() === root.child('linkKey/' + $id).val())"}}},
    # which player a browser is playing as (only its own, and only one it owns): lets the rules check friends
    "pidOf": {"$uid": {".read": "auth != null && auth.uid === $uid", ".write": "auth != null && auth.uid === $uid && (!newData.exists() || " + OWN("newData.val()") + ")", ".validate": "newData.isString()"}},
    # saved data for room scripts (game.data): each player's own values per game, and leaderboards
    "gameData": {"$game": {"$pid": {".read": OWN("$pid"), ".write": OWN("$pid"),
      "$k": {".validate": "newData.isString() && newData.val().length < 4000 && $k.matches(/^[A-Za-z0-9_-]{1,40}$/)"}}}},
    "gameBoards": {"$game": {"$board": {".read": SIGNED, ".indexOn": ["v"], "$pid": {".write": OWN("$pid"),
      ".validate": "newData.child('v').isNumber() && newData.child('n').isString() && newData.child('n').val().length <= 20"}}}},
    # safety: anyone signed in can send a report; only moderators can read or remove them
    "reports": {".read": ADMIN, ".indexOn": ["at"], "$id": {
      ".write": f"({LINKED} && !data.exists() && newData.exists() && " + OWN("newData.child('by').val()") + ") || (" + ADMIN + " && !newData.exists())",
      ".validate": "newData.child('type').isString() && newData.child('type').val().matches(/^(player|room|chat)$/) && newData.child('reason').isString() && newData.child('reason').val().length <= 60 && newData.child('details').isString() && newData.child('details').val().length <= 500 && newData.child('at').isNumber()"}},
    # bans (moderators only); a player can read their own ban
    "bans": {".read": ADMIN, "$pid": {".read": OWN("$pid"), ".write": ADMIN,
      ".validate": "newData.child('until').isNumber() && newData.child('reason').isString() && newData.child('reason').val().length <= 200"}},
    # coins: every change must be one of the allowed kinds (start, playing, daily, shop, pass purchase, creator's 90%, refund)
    "wallet": {"$pid": {".read": OWN("$pid"), ".write": WALLET_WRITE, ".validate": "newData.child('bal').isNumber()",
      "tk": {"done": {"$t": {".validate": "newData.val() === true && $t.matches(/^[emh]_[a-z]{2,12}$/)"}}, "day": {".validate": "newData.isNumber()"}, "sum": {".validate": "newData.isNumber()"}, "at": {".validate": "newData.isNumber()"}, "id": {".validate": "newData.isString()"}, "$other": {".validate": False}},
      "last": {".validate": "newData.child('kind').isString() && newData.child('price').isNumber() && newData.child('price').val() > 0"}}},
    "ownedAvatars": {"$pid": dict({".read": SIGNED, "$other": {".validate": False},
      # the Mansion is never sold: only a moderator can give it or take it back (js/core/gift-home.js)
      "house_mansion": {".write": ADMIN, ".validate": "newData.val() === true"}}, **{k: SKIN_RULE(k, v) for k, v in SKIN_PRICES.items()})},
    "gifts": {"mansion": {".read": ADMIN, "$pid": {".write": ADMIN, ".validate": "newData.child('n').isString() && newData.child('n').val().length <= 20 && newData.child('at').isNumber()"}}},
    "owned": {"$pid": {".read": OWN("$pid"), "$k": {".write": OWN("$pid") + " && ((" + OWNED_NEW + ") || (" + OWNED_REFUND + "))"}}},
    # game passes (made by the room's owner)
    "passes": {".read": SIGNED, "$rid": {"$pass": {".write": ROOM_OWNER_HERE,
      ".validate": "!newData.exists() || (newData.child('name').isString() && newData.child('name').val().length <= 40 && newData.child('price').isNumber() && newData.child('price').val() >= 10 && newData.child('price').val() <= 100000 && newData.child('price').val() % 10 === 0)"}}},
    # Team Create
    "roomCollab": {".read": SIGNED, "$rid": {"$pid": {".write": f"{ROOM_OWNER_HERE} || ({OWN('$pid')} && !newData.exists())", ".validate": "newData.isString() && newData.val().length <= 20"}}},
    "collabIndex": {"$pid": {".read": OWN("$pid"), "$rid": {".write": f"{ROOM_OWNER_HERE} || ({OWN('$pid')} && !newData.exists())", ".validate": "newData.val() === true"}}},
    "teamCreate": {"$rid": {".read": SIGNED,
      "who": {"$pid": {".write": f"{OWN('$pid')} && {EDITOR('$pid')}"}},
      "ops": {"$op": {".write": f"(!data.exists() && newData.exists() && {OWN(N('by'))} && {EDITOR(N('by'))}) || (data.exists() && !newData.exists() && {OWN(D('by'))})",
        ".validate": "newData.child('at').isNumber() && newData.child('kind').isString()"}}}},
    # Streams: streams/<pid> is the listing (only that player writes it; only from a public world/room and a
    # non-private server, never a Studio test), streamFrames/<pid> holds just two seconds (c = now, p = before),
    # streamViewers/<pid>/<viewer> counts who's watching.
    "streams": {".read": SIGNED, ".indexOn": ["t", "rk"], "$sid": {
      ".write": f"(!data.exists() && newData.exists() && $sid === {N('by')} && {OWN('$sid')} && {NOT_BANNED('$sid')} && {STREAM_OK}) || (data.exists() && {OWN('$sid')} && (!newData.exists() || {N('by')} === {D('by')}))",
      ".validate": "newData.child('by').isString() && newData.child('rk').isString() && newData.child('sk').isString() && newData.child('t').isNumber() && newData.child('title').isString() && newData.child('title').val().length <= 60 && newData.child('n').isString() && newData.child('n').val().length <= 20"}},
    "streamFrames": {"$sid": {".read": SIGNED,
      ".write": f"({OWN('$sid')} && root.child('streams/' + $sid).exists()) || (!newData.exists() && ({OWN('$sid')} || !root.child('streams/' + $sid).exists()))",
      "c": {".validate": "newData.isString() && newData.val().length < 100000"}, "p": {".validate": "newData.isString() && newData.val().length < 100000"},
      "n": {".validate": "newData.isNumber()"}, "$other": {".validate": False}}},
    "streamViewers": {"$sid": {".read": SIGNED, ".write": f"!newData.exists() && {OWN('$sid')}", "$pid": {".write": OWN("$pid"), ".validate": "newData.val() === true"}}},
    # parties
    "parties": {".read": SIGNED, "$id": {
      ".write": f"(!data.exists() && newData.exists() && {OWN(N('leader'))} && newData.child('members/' + newData.child('leader').val()).exists()) || (data.exists() && {OWN(D('leader'))})",
      "members": {"$pid": {".write": f"{OWN('$pid')} && (!newData.exists() || root.child('parties/' + $id + '/invited/' + $pid).exists() || root.child('parties/' + $id + '/leader').val() === $pid)", ".validate": "newData.child('n').isString()"}}}},
    "partyOf": {"$pid": {".read": OWN("$pid"), ".write": f"{OWN('$pid')} && (!newData.exists() || root.child('parties/' + newData.val() + '/members/' + $pid).exists() || newData.parent().parent().child('parties/' + newData.val() + '/members/' + $pid).exists())"}},
    "partyChat": {"$id": {".read": SIGNED, "$m": {".write": f"!data.exists() && {OWN(N('by'))} && root.child('parties/' + $id + '/members/' + newData.child('by').val()).exists()",
      ".validate": "newData.child('text').isString() && newData.child('text').val().length <= 200"}}},
    "friends": {".read": SIGNED, "$a": {"$b": {
      ".write": f"{LINKED} && (({OWN('$a')} && (!newData.exists() || data.exists() || root.child('friendReqs/' + $a + '/' + $b).exists())) || ({OWN('$b')} && (!newData.exists() || root.child('friendReqs/' + $b + '/' + $a).exists())))",
      ".validate": "newData.val() === true"}}},
  }
}

out = os.path.join(os.path.dirname(__file__), '..', 'firebase', 'database.rules.json')
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, 'w') as f:
    json.dump(rules, f, indent=2)
print('wrote', os.path.normpath(out))
