from PIL import Image,ImageDraw,ImageFont
from bidi.algorithm import get_display
from pathlib import Path
import subprocess,imageio_ffmpeg,math
HERE=Path(__file__).resolve().parent
LOGO=HERE/'moventis-logo.png'
FF=imageio_ffmpeg.get_ffmpeg_exe()
fonts={n:ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf' if n>=36 else 'C:/Windows/Fonts/segoeui.ttf',n) for n in [24,28,32,36,40,54,66,96]}
copy={
 'ru':('MOVENTIS · ОБУЧЕНИЕ','Чёрный список работников','Регистрация · Поиск · Урегулирование',6.8),
 'en':('MOVENTIS · TUTORIAL','Worker reports for moving companies','Register · Search · Resolve',5.6),
 'he':('MOVENTIS · הדרכה','רשימה שחורה לחברות הובלה','הרשמה · חיפוש · הסדרת מצב',5.7),
}
def ease(x):return 1-(1-max(0,min(1,x)))**3
def text(draw,s,xy,font,color,lang='en',anchor='mm'):
 draw.text(xy,get_display(s) if lang=='he' else s,font=fonts[font],fill=color,anchor=anchor)
for lang,(eyebrow,title,sub,duration) in copy.items():
 out=HERE/('intro-'+lang+'.mp4')
 process=subprocess.Popen([FF,'-y','-loglevel','error','-f','rawvideo','-pixel_format','rgb24','-video_size','1920x1080','-framerate','30','-i','pipe:0','-an','-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p',str(out)],stdin=subprocess.PIPE)
 for frame in range(math.ceil(duration*30)):
  t=frame/30;image=Image.new('RGB',(1920,1080),'#edf5f7');d=ImageDraw.Draw(image)
  # A restrained route line ties the teal accent to the moving-company brand.
  route=[(0,900),(150,900),(265,800),(400,800),(515,910),(670,910)]
  d.line(route,fill='#d1e9e9',width=9,joint='curve')
  y=round(190+40*(1-ease(t/.7)))
  d.rounded_rectangle((216,y+12,1704,905),radius=38,fill='#d2dfe3')
  d.rounded_rectangle((216,y,1704,890),radius=38,fill='#163948',outline='#227078',width=2)
  logo=Image.open(LOGO).convert('RGB').resize((500,150),Image.Resampling.LANCZOS)
  d.rounded_rectangle((690,35,1230,205),radius=18,fill='white')
  image.paste(logo,(710,45))
  if t>.35:
   text(d,eyebrow,(960,295+24*(1-ease((t-.35)/.6))),28,'#3bd0c1',lang)
  if t>.65:
   text(d,'BList',(960,425+30*(1-ease((t-.65)/.65))),96,'white')
  if t>1.0:
   size=54 if lang=='en' else 66
   text(d,title,(960,555+25*(1-ease((t-1)/.6))),size,'white',lang)
  if t>1.35:
   text(d,sub,(960,660),32,'#d3e6e8',lang)
  width=round(590*ease((t-1.45)/1.0));d.rounded_rectangle((665,728,665+max(1,width),734),radius=3,fill='#31c4b6')
  text(d,'blist.moventis.co.il',(960,816),28,'#bcd8de')
  text(d,'Moventis  /  BList',(960,991),28,'#40606a')
  if frame==90:image.save(HERE/('intro-'+lang+'-preview.png'))
  process.stdin.write(image.tobytes())
 process.stdin.close()
 if process.wait()!=0:raise RuntimeError('Intro render failed')
 print(lang+' intro ready',flush=True)
