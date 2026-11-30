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
def OWN(pid): return f"({LINKED} && root.child('owners/' + {pid}).val() === {ME})"
BY = "newData.child('by').val()"
ROOM_OWNER = lambda rid: OWN(f"root.child('rooms/' + {rid} + '/owner').val()")
SIGNED = "auth != null"
# Usernames no one can take (lowercase). "sync" is deliberately not here — it already belongs to the owner.
RESERVED = ["playerr", "playerrofficial", "official", "admin", "administrator", "moderator", "mod", "staff", "support", "help",
            "dash", "system", "root", "owner", "security", "team", "playerr_team", "playerrstaff", "playerr_support"]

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
      ".write": f"{LINKED} && ((!data.exists() && root.child('owners/' + newData.child('owner').val()).val() === {ME}) || (data.exists() && root.child('owners/' + data.child('owner').val()).val() === {ME}))",
      ".validate": "!data.exists() || newData.child('owner').val() === data.child('owner').val()",
      "name": {".validate": "newData.isString() && newData.val().length >= 1 && newData.val().length <= 50"},
      "desc": {".validate": "newData.isString() && newData.val().length <= 1000"},
      "thumb": {".validate": "newData.isString() && newData.val().length < 160000"},
      "visits": {".write": SIGNED, ".validate": "newData.isNumber() && ((!data.exists() && newData.val() === 1) || newData.val() === data.val() + 1)"},
      "likes": {".write": SIGNED, ".validate": "newData.isNumber() && newData.val() >= 0 && ((!data.exists() && newData.val() <= 1) || newData.val() === data.val() + 1 || newData.val() === data.val() - 1)"}}},
    "roomData": {"$rid": {
      ".read": f"auth != null && (root.child('rooms/' + $rid + '/public').val() !== false || {ROOM_OWNER('$rid')})",
      ".write": f"{LINKED} && ((!data.exists() && root.child('owners/' + newData.child('owner').val()).val() === {ME}) || (data.exists() && root.child('owners/' + data.child('owner').val()).val() === {ME}))",
      ".validate": "newData.child('json').isString() && newData.child('json').val().length < 2500000 && newData.child('script').isString() && newData.child('script').val().length < 100000"}},
    "roomLikes": {"$rid": {"$pid": {".read": SIGNED, ".write": OWN("$pid"), ".validate": "newData.val() === true"}}},
    "roomPhotos": {"$rid": {
      ".read": SIGNED,
      ".write": f"!newData.exists() && {ROOM_OWNER('$rid')}",
      "$photo": {
        ".write": f"{LINKED} && ((!data.exists() && newData.exists() && root.child('owners/' + newData.child('by').val()).val() === {ME}) || (data.exists() && !newData.exists() && (root.child('owners/' + data.child('by').val()).val() === {ME} || {ROOM_OWNER('$rid')})))",
        ".validate": "newData.child('data').isString() && newData.child('data').val().beginsWith('data:image/jpeg') && newData.child('data').val().length < 420000 && newData.child('at').isNumber()"}}},
    "presence": {"$rid": {".read": SIGNED, "$pid": {
      ".write": OWN("$pid"),
      ".validate": "newData.child('n').isString() && newData.child('n').val().length <= 20"}}},
    "chat": {"$rid": {
      ".read": SIGNED,
      ".write": f"!newData.exists() && {ROOM_OWNER('$rid')}",
      "$msg": {
        ".write": "!data.exists() && newData.exists() && " + OWN("newData.child('by').val()"),
        ".validate": "newData.child('text').isString() && newData.child('text').val().length >= 1 && newData.child('text').val().length <= 200 && newData.child('at').isNumber()"}}},
    "friendReqs": {"$to": {
      ".read": OWN("$to"),
      ".write": f"!newData.exists() && {OWN('$to')}",
      "$from": {
        ".read": OWN("$from"),
        ".write": f"{LINKED} && ((!data.exists() && newData.exists() && {OWN('$from')} && $from !== $to && root.child('profiles/' + $to + '/prefs/friendReqs').val() !== 'nobody' && !root.child('friends/' + $to + '/' + $from).exists()) || (!newData.exists() && ({OWN('$to')} || {OWN('$from')})))"}}},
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
