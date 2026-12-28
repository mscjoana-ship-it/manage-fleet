import requests

SUPABASE_URL = "https://hqwygndpwicvdbhfwzpa.supabase.co"
SUPABASE_KEY = "sb_publishable_8ENcvJ-ZYsvXYLWUupCKzw_rg1uGZOE"
SERIAL_NUMBER = "QTW04047"  # Matches your newly added unit

url = f"{SUPABASE_URL}/rest/v1/fleet_units?serial_number=eq.{SERIAL_NUMBER}"
headers = {
    "apikey": SUPABASE_KEY,
    "Authorization": f"Bearer {SUPABASE_KEY}",
    "Content-Type": "application/json",
    "Prefer": "return=minimal"
}

# Simulate actual machine data with low Cyan toner and a service error
payload = {
    "counter_total": 48210,
    "toner_c": 12,
    "toner_m": 85,
    "toner_y": 90,
    "toner_k": 45,
    "error_code": "E000-0001"
}

res = requests.patch(url, json=payload, headers=headers)
if res.status_code in [200, 204]:
    print("🚀 Successfully updated QTW04047 in Supabase!")