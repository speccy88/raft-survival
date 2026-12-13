import type {Metadata, Viewport} from 'next';
import './globals.css';
export const viewport:Viewport={width:'device-width',initialScale:1,userScalable:false,maximumScale:1,viewportFit:'cover',themeColor:'#06304d'}
export const metadata:Metadata={title:'Raft Survival',description:'Construis ton radeau et explore trois îles pour retrouver les pièces de la radio, en solo ou à quatre.',icons:{icon:'/media/icons/sail.webp',apple:'/media/icons/sail.webp'},appleWebApp:{capable:true,statusBarStyle:'black-translucent'}}
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="fr-CA"><body>{children}</body></html>}
