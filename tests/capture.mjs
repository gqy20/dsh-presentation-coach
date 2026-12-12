import { writeFile } from 'node:fs/promises'

/** Some Electron compositors return a transparent frame after a window switch. */
export async function captureDesktop(page, path) {
  await page.bringToFront()
  const cdp = await page.context().newCDPSession(page)
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const bytes = await page.screenshot({timeout:5000}).catch(async () => {
        const shot = await cdp.send('Page.captureScreenshot', {format:'png', fromSurface:attempt % 2 === 0})
        return Buffer.from(shot.data,'base64')
      })
      const visible = await page.evaluate(async base64 => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + base64
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = 100; canvas.height = 80
        const ctx = canvas.getContext('2d')
        ctx.drawImage(image,0,0,100,80)
        const pixels = ctx.getImageData(0,0,100,80).data
        const colors = new Set()
        for(let i=0;i<pixels.length;i+=4) if(pixels[i+3]>200) colors.add(pixels[i]*65536+pixels[i+1]*256+pixels[i+2])
        return colors.size > 32
      }, bytes.toString('base64'))
      if (visible) { await writeFile(path,bytes); return }
    }
    throw new Error('桌面截图为空白，未保存为验收证据')
  } finally { await cdp.detach() }
}
