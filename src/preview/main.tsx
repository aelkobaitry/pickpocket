import { boot } from '../boot.tsx'
import Preview from './Preview.tsx'

// One page per screen: /previews/<mode>.
boot(<Preview mode={window.location.pathname.split('/').at(-1) || '6'} />)
