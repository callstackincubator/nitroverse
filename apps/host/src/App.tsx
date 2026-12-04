import {
  ScrollView,
  ScrollViewContent,
  Text,
  useColorScheme,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { modules, type CatalogEntry } from './catalog.generated'

function ModuleRow({ entry, primary }: { entry: CatalogEntry; primary: string }) {
  return (
    <View layout={{ paddingVertical: 12 }}>
      <Text fontSize={17} color={primary}>
        {entry.name}
      </Text>
      <Text
        fontSize={13}
        color={0x666666ff}
        layout={{ marginTop: 2 }}
      >{`${entry.packageName}@${entry.version}`}</Text>
      <Text
        fontSize={13}
        color={0x666666ff}
        layout={{ marginTop: 2 }}
      >{`${entry.status} · ${entry.platforms.join(', ')}`}</Text>
    </View>
  )
}

export function App() {
  const colorScheme = useColorScheme()
  const insets = useSafeAreaInsets()
  const primary = colorScheme === 'dark' ? 'white' : 'black'
  return (
    <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
      <ScrollViewContent
        layout={{ padding: 20, paddingTop: insets.top + 20, paddingBottom: insets.bottom + 20 }}
      >
        <Text fontSize={28} color={primary}>
          Nitroverse
        </Text>
        <Text
          color={0x666666ff}
          layout={{ marginTop: 4, marginBottom: 16 }}
        >{`${modules.length} linked module${modules.length === 1 ? '' : 's'}`}</Text>
        {modules.length === 0 ? (
          <Text color={0x666666ff}>No modules linked yet</Text>
        ) : (
          modules.map((entry) => (
            <ModuleRow key={entry.packageName} entry={entry} primary={primary} />
          ))
        )}
      </ScrollViewContent>
    </ScrollView>
  )
}
