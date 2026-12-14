import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'qrcode';
import Svg, { Rect } from 'react-native-svg';
import {
  formatDuration,
  formatEventDate,
  formatEventTime,
  type WalletTicket,
} from '../lib/api';

function QrMatrixSvg({ value, size = 120 }: { value: string; size?: number }) {
  const cells = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const data = qr.modules.data;
    const rects: Array<{ x: number; y: number }> = [];
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (data[r * count + c]) {
          rects.push({ x: c, y: r });
        }
      }
    }
    return { count, rects };
  }, [value]);

  const cellSize = size / cells.count;

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Rect x={0} y={0} width={size} height={size} fill="#FFFFFF" />
      {cells.rects.map((pt, idx) => (
        <Rect
          key={idx}
          x={pt.x * cellSize}
          y={pt.y * cellSize}
          width={cellSize}
          height={cellSize}
          fill="#0D1510"
        />
      ))}
    </Svg>
  );
}

const LEFT_BARS = [3, 1.5, 4, 2, 1.5, 3];
const RIGHT_BARS = [3, 1.5, 2, 4, 1.5, 3];

export function EventTicketPass({
  ticket,
  attendeeName,
}: {
  ticket: WalletTicket;
  attendeeName: string;
}) {
  const duration = formatDuration(ticket.eventStartsAt, ticket.eventEndsAt);
  const shortPassCode = ticket.ticketCode.replace(/^MME-TKT-/, '');
  const formatLabel =
    ticket.eventFormat === 'in_person'
      ? 'In Person'
      : ticket.eventFormat === 'online'
        ? 'Online'
        : 'Hybrid';

  return (
    <View style={styles.wrapper}>
      <View style={styles.header}>
        <Text style={styles.dateText}>
          {formatEventDate(ticket.eventStartsAt, ticket.eventTimezone)},{' '}
          {formatEventTime(ticket.eventStartsAt, ticket.eventTimezone)}
        </Text>
        <Text style={styles.titleText} numberOfLines={1}>
          {ticket.eventTitle}
        </Text>
      </View>

      <View style={styles.stackedLip} />

      <View style={styles.card}>
        <View style={styles.topBody}>
          <View style={styles.attendeeRow}>
            <View>
              <Text style={styles.mutedLabel}>Attendee</Text>
              <Text style={styles.attendeeName}>{attendeeName}</Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                {
                  backgroundColor:
                    ticket.status === 'valid'
                      ? 'rgba(74, 222, 128, 0.35)'
                      : '#E4EBE5',
                },
              ]}
            >
              <Text style={styles.statusText}>{ticket.status.toUpperCase()}</Text>
            </View>
          </View>

          <View style={styles.timelineBlock}>
            <View style={styles.timeRow}>
              <Text style={styles.timeMuted}>
                {formatEventTime(ticket.eventStartsAt, ticket.eventTimezone)}
              </Text>
              <Text style={styles.durationText}>{duration}</Text>
              <Text style={styles.timeMuted}>
                {formatEventTime(ticket.eventEndsAt, ticket.eventTimezone)}
              </Text>
            </View>

            <View style={styles.lineRow}>
              <View style={styles.dotSolid} />
              <View style={styles.lineSolid} />
              <Ionicons name="ticket-outline" size={16} color="#0D1510" />
              <View style={styles.lineDashed} />
              <View style={styles.dotHollow} />
            </View>

            <View style={styles.venueRow}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.venueBold} numberOfLines={1}>
                  {ticket.venueCity ??
                    (ticket.eventFormat === 'online' ? 'Online' : 'Venue TBA')}
                </Text>
                <Text style={styles.venueSub} numberOfLines={1}>
                  {ticket.venueName ?? 'Digital Entry'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.venueBold}>{formatLabel}</Text>
                <Text style={styles.venueSub}>General Admission</Text>
              </View>
            </View>
          </View>

          <View style={styles.refBlock}>
            <Text style={styles.mutedLabel}>Booking Reference</Text>
            <Text style={styles.refText}>{ticket.bookingReference}</Text>
          </View>

          <View style={styles.metaGrid}>
            <View style={styles.metaCol}>
              <Text style={styles.metaLabel}>Tier</Text>
              <Text style={styles.metaValue} numberOfLines={1}>
                {ticket.ticketTypeName}
              </Text>
            </View>
            <View style={styles.metaCol}>
              <Text style={styles.metaLabel}>Pass</Text>
              <Text style={styles.metaValue} numberOfLines={1}>
                {shortPassCode}
              </Text>
            </View>
            <View style={styles.metaCol}>
              <Text style={styles.metaLabel}>Entry</Text>
              <Text style={styles.metaValue}>{ticket.status.toUpperCase()}</Text>
            </View>
          </View>
        </View>

        {/* Semicircular Perforation Cutouts */}
        <View style={styles.perforationRow}>
          <View style={[styles.cutout, { marginLeft: -14 }]} />
          <View style={styles.dashedDivider} />
          <View style={[styles.cutout, { marginRight: -14 }]} />
        </View>

        {/* QR Stub */}
        <View style={styles.qrStub}>
          <View style={styles.barsGroup}>
            {LEFT_BARS.map((w, idx) => (
              <View key={idx} style={[styles.bar, { width: w }]} />
            ))}
          </View>
          <QrMatrixSvg value={ticket.qrToken} size={116} />
          <View style={styles.barsGroup}>
            {RIGHT_BARS.map((w, idx) => (
              <View key={idx} style={[styles.bar, { width: w }]} />
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { width: '100%', marginBottom: 24 },
  header: { marginBottom: 10, paddingHorizontal: 4 },
  dateText: { color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: '500' },
  titleText: { color: '#FFFFFF', fontSize: 20, fontWeight: '700', marginTop: 2 },
  stackedLip: {
    width: '88%',
    alignSelf: 'center',
    height: 12,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginBottom: -4,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    overflow: 'hidden',
  },
  topBody: { padding: 22, gap: 16 },
  attendeeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  mutedLabel: { color: '#5B6B60', fontSize: 12, fontWeight: '500' },
  attendeeName: { color: '#0D1510', fontSize: 20, fontWeight: '700', marginTop: 2 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  statusText: { color: '#0D1510', fontSize: 11, fontWeight: '700' },
  timelineBlock: { gap: 6 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  timeMuted: { color: '#5B6B60', fontSize: 12, fontWeight: '500' },
  durationText: { color: '#0D1510', fontSize: 12, fontWeight: '700' },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dotSolid: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#0D1510' },
  lineSolid: { flex: 1, height: 2, backgroundColor: '#0D1510' },
  lineDashed: {
    flex: 1,
    borderTopWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(91,107,96,0.45)',
  },
  dotHollow: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#0D1510',
  },
  venueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  venueBold: { color: '#0D1510', fontSize: 15, fontWeight: '700' },
  venueSub: { color: '#5B6B60', fontSize: 12, marginTop: 2 },
  refBlock: { gap: 2 },
  refText: { color: '#0D1510', fontSize: 17, fontWeight: '700' },
  metaGrid: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4 },
  metaCol: { flex: 1, alignItems: 'center' },
  metaLabel: { color: '#5B6B60', fontSize: 11, fontWeight: '500' },
  metaValue: { color: '#0D1510', fontSize: 15, fontWeight: '700', marginTop: 2 },
  perforationRow: { flexDirection: 'row', alignItems: 'center' },
  cutout: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#0D1510' },
  dashedDivider: {
    flex: 1,
    borderTopWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#D9E2DA',
    marginHorizontal: 4,
  },
  qrStub: {
    paddingVertical: 18,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  barsGroup: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 92 },
  bar: { height: '100%', backgroundColor: '#0D1510', borderRadius: 1 },
});
