import theme from './theme.json'
import {version} from '../../package.json'
declare const coachBuild:string
export const renderer={version,build:typeof coachBuild==='string'?coachBuild:'local',themeVersion:theme.version}
