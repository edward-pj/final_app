/**
 * Stylised "map" view — a pseudo-map for Expo Go preview (no native maps needed).
 * Dark tactical grid with colored pins.
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image, Dimensions } from 'react-native';
import { MapPin, Star } from 'lucide-react-native';
import { colors, radius, fontWeight } from '../src/theme';

const { width } = Dimensions.get('window');

type Pin = {
  id: string;
  name: string;
  lat_rel: number; // 0..1 within map
  lng_rel: number;
  avatar?: string;
  rating?: number;
  color?: string;
  isUser?: boolean;
};

type Props = {
  height?: number;
  pins: Pin[];
  onPinPress?: (id: string) => void;
  selectedId?: string;
};

export default function MapView({ height = 360, pins, onPinPress, selectedId }: Props) {
  return (
    <View style={[styles.map, { height }]} testID="pseudo-map">
      {/* Grid background */}
      {Array.from({ length: 8 }).map((_, i) => (
        <View key={`h${i}`} style={[styles.gridH, { top: `${(i + 1) * 11}%` }]} />
      ))}
      {Array.from({ length: 6 }).map((_, i) => (
        <View key={`v${i}`} style={[styles.gridV, { left: `${(i + 1) * 14}%` }]} />
      ))}

      {/* Roads */}
      <View style={[styles.road, { top: '35%', transform: [{ rotate: '-12deg' }] }]} />
      <View style={[styles.road, { top: '65%', transform: [{ rotate: '8deg' }] }]} />
      <View style={[styles.roadV, { left: '40%', transform: [{ rotate: '-8deg' }] }]} />

      {/* Pulse ring at user location */}
      <View style={[styles.userRing, { left: '48%', top: '48%' }]} />

      {pins.map((p) => (
        <TouchableOpacity
          key={p.id}
          testID={`map-pin-${p.id}`}
          activeOpacity={0.8}
          onPress={() => onPinPress?.(p.id)}
          style={[
            styles.pinWrap,
            {
              left: `${p.lng_rel * 100}%`,
              top: `${p.lat_rel * 100}%`,
            },
          ]}
        >
          {p.isUser ? (
            <View style={styles.userPin}>
              <View style={styles.userDot} />
            </View>
          ) : (
            <View
              style={[
                styles.pinBubble,
                { backgroundColor: p.color || colors.brand.primary },
                selectedId === p.id && styles.pinSelected,
              ]}
            >
              {p.avatar ? (
                <Image source={{ uri: p.avatar }} style={styles.pinAvatar} />
              ) : (
                <MapPin size={18} color="#fff" />
              )}
            </View>
          )}
          {p.rating && !p.isUser && (
            <View style={styles.ratingTag}>
              <Star size={8} color={colors.brand.accent} fill={colors.brand.accent} />
              <Text style={styles.ratingText}>{p.rating.toFixed(1)}</Text>
            </View>
          )}
        </TouchableOpacity>
      ))}

      <View style={styles.northBadge}>
        <Text style={styles.northText}>N</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  map: {
    width: '100%',
    backgroundColor: '#0A0E14',
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border.subtle,
    position: 'relative',
  },
  gridH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  gridV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  road: {
    position: 'absolute',
    left: -50,
    right: -50,
    height: 14,
    backgroundColor: 'rgba(0, 122, 255, 0.08)',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(0, 122, 255, 0.15)',
  },
  roadV: {
    position: 'absolute',
    top: -50,
    bottom: -50,
    width: 12,
    backgroundColor: 'rgba(255, 149, 0, 0.06)',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(255, 149, 0, 0.15)',
  },
  userRing: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: 40,
    marginLeft: -40,
    marginTop: -40,
    borderWidth: 2,
    borderColor: 'rgba(0, 122, 255, 0.3)',
    backgroundColor: 'rgba(0, 122, 255, 0.08)',
  },
  pinWrap: { position: 'absolute', marginLeft: -22, marginTop: -22, alignItems: 'center' },
  pinBubble: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  pinSelected: { borderColor: colors.brand.accent, transform: [{ scale: 1.15 }] },
  pinAvatar: { width: 38, height: 38, borderRadius: 19 },
  userPin: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.brand.primary,
    borderWidth: 3,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' },
  ratingTag: {
    position: 'absolute',
    top: 36,
    backgroundColor: colors.bg.elevated,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderWidth: 1,
    borderColor: colors.border.subtle,
  },
  ratingText: { color: colors.text.primary, fontSize: 9, fontWeight: fontWeight.bold },
  northBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: colors.bg.elevated,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.subtle,
  },
  northText: { color: colors.text.primary, fontSize: 10, fontWeight: fontWeight.bold, letterSpacing: 1 },
});
