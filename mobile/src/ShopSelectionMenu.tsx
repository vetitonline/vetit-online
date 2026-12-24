import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';

type Option = {slug: string; label: string};

export function ShopSelectionMenu({label, options, selectedSlug, onSelect, testID}: {
  label: string;
  testID?: string;
  options: readonly Option[];
  selectedSlug?: string;
  onSelect: (slug: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const selected = options.find(option => option.slug === selectedSlug);

  return <View style={styles.menu}>
    <Pressable
      testID={testID&&selected?testID+'-selected-'+(selected.slug||'all'):testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={selected ? {text: selected.label} : undefined}
      accessibilityState={{expanded}}
      style={styles.row}
      onPress={() => setExpanded(current => !current)}
    >
      <View style={styles.heading}>
        <Text style={styles.label}>{label}</Text>
        {selected && <Text style={styles.selection}>{selected.label}</Text>}
      </View>
      <Text accessible={false} style={styles.selection}>{expanded ? '▴' : '▾'}</Text>
    </Pressable>
    {expanded && options.map(option => {
      const isSelected = option.slug === selectedSlug;
      return <Pressable
        key={option.slug}
        testID={testID?testID+'-option-'+(option.slug||'all'):undefined}
        accessibilityRole="button"
        accessibilityState={{selected: isSelected}}
        style={[styles.row, styles.option, isSelected && styles.selected]}
        onPress={() => {
          setExpanded(false);
          onSelect(option.slug);
        }}
      >
        <Text style={[styles.selection, isSelected && styles.selectedText]}>{option.label}</Text>
      </Pressable>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  menu: {borderWidth: 1, borderColor: '#e8e1ed', borderRadius: 12, backgroundColor: '#ffffff', overflow: 'hidden'},
  row: {minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 10},
  heading: {flex: 1, gap: 3},
  label: {color: '#452779', fontWeight: '700'},
  selection: {color: '#292431', flexShrink: 1},
  option: {borderTopWidth: 1, borderTopColor: '#e8e1ed'},
  selected: {backgroundColor: '#6339a8'},
  selectedText: {color: '#ffffff', fontWeight: '700'},
});
