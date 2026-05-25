# Proxy IP Plan for China Backend Access

## Problem
- Current backend (opc.octile.eu.cc) may be slow/blocked in China
- Need reliable route from Worker → Backend for Chinese users

## Architecture

### Current
```
Client → api.octile.eu.cc (Worker) → opc.octile.eu.cc (VPS)
```

### Proposed with Fallback
```
Client → api.octile.eu.cc (Worker)
              ↓ try first
         cn-api.octile.eu.cc → Optimized IP → opc.octile.eu.cc
              ↓ if fails (3s timeout)
         opc.octile.eu.cc (direct fallback)
```

## DNS Setup (Cloudflare)
| Record | Type | Value | Proxy |
|--------|------|-------|-------|
| cn-api | A | 104.18.88.213 | Proxied |

## Optimized IPs (Working)
| IP | Latency | Carrier | Location | Updated |
|----|---------|---------|----------|---------|
| 104.18.88.213 | 55ms | Mobile | HKG | 2026-05-15 |
| 104.16.248.97 | 56ms | Mobile | HKG | 2026-05-15 |
| 162.159.48.85 | 67ms | Telecom | SIN | 2026-05-15 |

Source: https://www.wetest.vip/page/cloudflare/address_v4.html

## Worker Implementation

### Environment Variables
- `BACKEND_ORIGIN` = "https://opc.octile.eu.cc" (existing, default fallback)
- `BACKEND_CN` = "https://cn-api.octile.eu.cc" (new, primary)

### Logic
1. Try BACKEND_CN first (cn-api.octile.eu.cc)
2. If timeout/error within 3 seconds → fallback to BACKEND_ORIGIN (opc.octile.eu.cc)
3. On failure, could try next IP from backup list

### Backup IP List (if primary IP blocked)
```
104.18.88.213 → 104.16.248.97 → 162.159.48.85
```

## Risks & Mitigations
| Risk | Mitigation |
|------|------------|
| Optimized IP banned | Automatic fallback to opc.octile.eu.cc |
| IP goes down | 3s timeout triggers fallback |
| All IPs blocked | opc.octile.eu.cc as permanent fallback |

## Deployment Steps
1. Add DNS: cn-api → 104.18.88.213 (Proxied)
2. Deploy Worker with new env vars
3. Monitor logs for fallback frequency

## Source
- IP list: https://www.wetest.vip/page/cloudflare/address_v4.html
- Updated every 15 minutes