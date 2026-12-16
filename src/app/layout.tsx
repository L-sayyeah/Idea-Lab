import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import './base.css'
export const metadata:Metadata={title:'IDEA LAB · 创意实验室',description:'记录创意、验证想法、展示作品',icons:{icon:'/art/mark.svg'}}
export default function Layout({children}:{children:ReactNode}){
 return <html lang="zh-CN"><body>{children}</body></html>
}

