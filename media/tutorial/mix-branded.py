from pathlib import Path
import subprocess,imageio_ffmpeg,json
HERE=Path(__file__).resolve().parent;FF=imageio_ffmpeg.get_ffmpeg_exe()
items=[('ru','BList-tutorial-ru.mp4',113.56,6.8),('en','BList-tutorial-en.mp4',93.2,5.6),('he','BList-tutorial-he-final.mp4',95.3,5.7)]
for lang,source,duration,intro in items:
 filters=(f'[1:v]format=rgba,fade=t=out:st={intro-.65}:d=0.65:alpha=1[title];'
  f"[0:v][title]overlay=eof_action=pass:enable='lt(t,{intro})',format=yuv420p[picture];"
  '[0:a]aresample=48000,loudnorm=I=-16:TP=-2:LRA=9,aresample=48000,asplit=2[voice][duck];'
  f'[2:a]atrim=duration={duration},asetpts=PTS-STARTPTS,loudnorm=I=-27:TP=-6:LRA=7,aresample=48000,afade=t=in:d=0.6,afade=t=out:st={duration-3}:d=3[music];'
  '[music][duck]sidechaincompress=threshold=0.025:ratio=5:attack=25:release=500[bed];'
  '[voice][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.96:level=false[audio]')
 output=HERE/f'BList-Moventis-{lang}-branded.mp4'
 subprocess.run([FF,'-y','-hide_banner','-loglevel','error','-i',str(HERE/source),'-i',str(HERE/f'intro-{lang}.mp4'),'-i',str(HERE/'background-music.wav'),'-filter_complex',filters,'-map','[picture]','-map','[audio]','-c:v','libx264','-preset','veryfast','-crf','20','-r','30','-c:a','aac','-b:a','192k','-ar','48000','-t',str(duration),'-movflags','+faststart',str(output)],check=True)
 print(lang+' branded mix ready',flush=True)
 subprocess.run([FF,'-y','-loglevel','error','-ss','3','-i',str(output),'-frames:v','1',str(HERE/f'branded-{lang}-3.jpg')],check=True)
