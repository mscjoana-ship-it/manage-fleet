import os
import socket
import sys
import requests

# Default fallback (Kyocera Taskalfa 3252ci)
PRINTER_IP = "192.168.0.150"
SERIAL_NUMBER = "VPR8701973"
COMMUNITY = "public"

if getattr(sys, 'frozen', False):
    exe_dir = os.path.dirname(sys.executable)
else:
    exe_dir = os.path.dirname(os.path.abspath(__file__))

config_path = os.path.join(exe_dir, "config.txt")
if os.path.exists(config_path):
    with open(config_path, "r") as f:
        for line in f:
            if "=" in line:
                key, val = line.strip().split("=", 1)
                if key.upper() == "PRINTER_IP":
                    PRINTER_IP = val.strip()
                elif key.upper() == "SERIAL_NUMBER":
                    SERIAL_NUMBER = val.strip()
                elif key.upper() == "COMMUNITY":
                    COMMUNITY = val.strip()

SUPABASE_URL = "https://hqwygndpwicvdbhfwzpa.supabase.co"
SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imhxd3lnbmRwd2ljdmRiaGZ3enBhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkzNjE5MTUsImV4cCI6MjEwNDkzNzkxNX0.ZVl5qdJcqq2V-RrLyRuadDaCwEdGQ3ludXvCoWTZZOg"


def encode_oid(oid_str):
    parts = [int(x) for x in oid_str.strip('.').split('.')]
    encoded = bytearray([40 * parts[0] + parts[1]])
    for p in parts[2:]:
        if p == 0:
            encoded.append(0)
        else:
            temp = []
            while p > 0:
                temp.append(p & 0x7F)
                p >>= 7
            temp.reverse()
            for i in range(len(temp) - 1):
                temp[i] |= 0x80
            encoded.extend(temp)
    return bytes([0x06, len(encoded)]) + bytes(encoded)


def snmp_get_raw(ip, oid_str, community="public"):
    oid_bytes = encode_oid(oid_str)
    varbind = bytes([0x30, len(oid_bytes) + 2]) + oid_bytes + bytes([0x05, 0x00])
    varbind_list = bytes([0x30, len(varbind)]) + varbind

    req_id = bytes([0x02, 0x04, 0x12, 0x34, 0x56, 0x78])
    err = bytes([0x02, 0x01, 0x00])
    err_idx = bytes([0x02, 0x01, 0x00])
    pdu_body = req_id + err + err_idx + varbind_list
    pdu = bytes([0xA0, len(pdu_body)]) + pdu_body

    version = bytes([0x02, 0x01, 0x01])
    comm_bytes = community.encode('ascii')
    comm = bytes([0x04, len(comm_bytes)]) + comm_bytes

    msg_body = version + comm + pdu
    packet = bytes([0x30, len(msg_body)]) + msg_body

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(2.5)
    try:
        sock.sendto(packet, (ip, 161))
        data, _ = sock.recvfrom(1024)
        return data
    except Exception:
        return None
    finally:
        sock.close()


def snmp_get_int(ip, oid_str, community="public"):
    data = snmp_get_raw(ip, oid_str, community)
    if not data:
        return None
    for i in range(len(data) - 2, -1, -1):
        if data[i] in (0x02, 0x41, 0x42):
            val_len = data[i + 1]
            if i + 2 + val_len == len(data):
                return int.from_bytes(data[i + 2 : i + 2 + val_len], byteorder='big')
    return None


def snmp_get_str(ip, oid_str, community="public"):
    data = snmp_get_raw(ip, oid_str, community)
    if not data:
        return ""
    for i in range(len(data) - 2, -1, -1):
        if data[i] == 0x04:  # OctetString
            val_len = data[i + 1]
            if i + 2 + val_len == len(data):
                return data[i + 2 : i + 2 + val_len].decode('utf-8', errors='ignore').strip()
    return ""


def get_error_state(ip, community="public"):
    # hrPrinterDetectedErrorState (bitmask)
    data = snmp_get_raw(ip, "1.3.6.1.2.1.25.3.5.1.2.1", community)
    if not data:
        return "Ready"
    for i in range(len(data) - 2, -1, -1):
        if data[i] == 0x04:
            val_len = data[i + 1]
            if i + 2 + val_len == len(data):
                err_bytes = data[i + 2 : i + 2 + val_len]
                val = int.from_bytes(err_bytes, byteorder='big')
                if val == 0:
                    return "Ready"
                flags = []
                if val & 0x80: flags.append("Low Paper")
                if val & 0x40: flags.append("No Paper")
                if val & 0x20: flags.append("Low Toner")
                if val & 0x10: flags.append("No Toner")
                if val & 0x08: flags.append("Door Open")
                if val & 0x04: flags.append("Paper Jam")
                if val & 0x02: flags.append("Offline")
                if val & 0x01: flags.append("Service Needed")
                return ", ".join(flags) if flags else "Ready"
    return "Ready"


def sync_copier():
    print(f"Reading copier at {PRINTER_IP} (Serial: {SERIAL_NUMBER})...")

    # Sum all Kyocera paper-size rows (.1.1 to .1.25) to get the exact billing total
    kyocera_total = 0
    kyocera_bw = 0
    found_any = False

    for i in range(1, 26):
        t = snmp_get_int(PRINTER_IP, f"1.3.6.1.4.1.1347.42.2.1.1.1.6.1.{i}", COMMUNITY)
        if t is None:
            continue
        found_any = True
        bw = snmp_get_int(PRINTER_IP, f"1.3.6.1.4.1.1347.42.2.1.1.1.7.1.{i}", COMMUNITY) or 0
        kyocera_total += t
        kyocera_bw += bw

    if not found_any:
        kyocera_total = None
        kyocera_bw = None
        kyocera_color = None
    else:
        # Ensures Total = B&W + Color with zero rounding/type drift
        kyocera_color = max(0, kyocera_total - kyocera_bw)

    # Fallback to standard counter if not a Kyocera unit
    if kyocera_total is None:
        kyocera_total = snmp_get_int(PRINTER_IP, "1.3.6.1.2.1.43.10.2.1.4.1.1", COMMUNITY)

    if kyocera_total is None:
        print("FAILED: Walang valid na counter value.")
        return

    payload = {"counter_total": kyocera_total}
    if kyocera_bw is not None:
        payload["counter_black"] = kyocera_bw
    if kyocera_color is not None:
        payload["counter_color"] = kyocera_color

    print(f"Counter -> Total: {kyocera_total} | B&W: {kyocera_bw} | Color: {kyocera_color}")

    toners = {}
    drums = {}

    # Scan supplies 1..12 (covers Toner CMYK + Drum CMYK + Waste Toner)
    for idx in range(1, 13):
        desc = snmp_get_str(PRINTER_IP, f"1.3.6.1.2.1.43.11.1.1.6.1.{idx}", COMMUNITY)
        if not desc:
            continue
        lvl = snmp_get_int(PRINTER_IP, f"1.3.6.1.2.1.43.11.1.1.9.1.{idx}", COMMUNITY)
        max_lvl = snmp_get_int(PRINTER_IP, f"1.3.6.1.2.1.43.11.1.1.8.1.{idx}", COMMUNITY)
        if lvl is None or not max_lvl or max_lvl <= 0:
            continue

        pct = max(0, min(100, int((lvl / max_lvl) * 100)))
        d = desc.lower().strip()
        print(f"  Supply #{idx}: '{desc}' = {pct}% ({lvl}/{max_lvl})")

        # Match Waste Toner Box FIRST (since its name also contains "toner")
        if "waste" in d:
            payload["waste_toner"] = pct
            print(f"Matched Waste Toner: {pct}%")

        # Match Toner (works for "Cyan Toner", "TK-8339C", etc.)
        elif "toner" in d or d.startswith("tk-"):
            if "cyan" in d or d.endswith("c") or " c " in d:
                toners["toner_c"] = pct
            elif "magenta" in d or d.endswith("m") or " m " in d:
                toners["toner_m"] = pct
            elif "yellow" in d or d.endswith("y") or " y " in d:
                toners["toner_y"] = pct
            elif "black" in d or d.endswith("k") or " k " in d:
                toners["toner_k"] = pct

        # Match Drum (works for "Cyan Drum", "DK-8350C", etc.)
        elif "drum" in d or "imaging" in d or "photoconductor" in d or d.startswith("dk-"):
            if "cyan" in d or d.endswith("c") or " c " in d:
                drums["drum_c"] = pct
            elif "magenta" in d or d.endswith("m") or " m " in d:
                drums["drum_m"] = pct
            elif "yellow" in d or d.endswith("y") or " y " in d:
                drums["drum_y"] = pct
            elif "black" in d or d.endswith("k") or " k " in d:
                drums["drum_k"] = pct

    # Update Toner columns
    payload.update(toners)
    if toners:
        payload["toner_percentage"] = min(toners.values())
        print(f"Matched Toners: {toners}")

    # Update Drum columns
    payload.update(drums)
    if drums:
        payload["drum_life"] = min(drums.values())
        print(f"Matched Drums: {drums}")

    # Update Error Code / Status
    status = get_error_state(PRINTER_IP, COMMUNITY)
    payload["error_code"] = status
    print(f"Status: {status}")

    url = f"{SUPABASE_URL}/rest/v1/fleet_units?serial_number=eq.{SERIAL_NUMBER}"
    headers = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation"
    }
    resp = requests.patch(url, json=payload, headers=headers)
    print(f"Supabase Status: {resp.status_code} | Response: {resp.text}")


if __name__ == "__main__":
    sync_copier()