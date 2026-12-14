import sys, json
import numpy as np
from PIL import Image
from collections import deque
src, outdir = sys.argv[1], sys.argv[2]
names = {'01_Rovospino':'bramble','02_Lamentatrice':'banshee','03_Gigante_di_Torba':'peatgolem','04_Fuoco_del_Pantano':'marshwisp'}
poses = ['idle','attack','weak']
meta = {}
import glob, os
for f in sorted(glob.glob(src+'/0*.png')):
    key = names[os.path.basename(f)[:-4]]
    im = Image.open(f).convert('RGBA')
    a = np.array(im)
    al = a[...,3]
    S = 6
    small = np.array(Image.fromarray(al).resize((al.shape[1]//S, al.shape[0]//S), Image.BOX)) > 20
    H, W = small.shape
    lab = np.zeros((H,W), int); n = 0; sizes = []
    for y in range(H):
        for x in range(W):
            if small[y,x] and not lab[y,x]:
                n += 1; q = deque([(y,x)]); lab[y,x] = n; c = 0; ys=[];xs=[]
                while q:
                    cy,cx = q.popleft(); c += 1; ys.append(cy); xs.append(cx)
                    for dy in (-1,0,1):
                        for dx in (-1,0,1):
                            ny,nx = cy+dy,cx+dx
                            if 0<=ny<H and 0<=nx<W and small[ny,nx] and not lab[ny,nx]:
                                lab[ny,nx] = n; q.append((ny,nx))
                sizes.append((c, n, np.mean(ys), np.mean(xs)))
    sizes.sort(reverse=True)
    seeds = sizes[:3]
    # ordina: in alto a sinistra, in alto a destra, in basso
    seeds.sort(key=lambda s: (s[2] > H*0.5, s[3]))
    cl = np.zeros((H,W), int)
    ys, xs = np.mgrid[0:H,0:W]
    # assegna ogni componente al seme più vicino (distanza minima tra pixel)
    seedpix = [np.argwhere(lab==s[1]) for s in seeds]
    for c, lid, my, mx in sizes:
        pts = np.argwhere(lab==lid)
        best = None; bd = 1e9
        for i,sp in enumerate(seedpix):
            sub = sp[::max(1,len(sp)//400)]
            d = np.min(np.abs(sub[:,None,0]-pts[None,::max(1,len(pts)//50),0]) + np.abs(sub[:,None,1]-pts[None,::max(1,len(pts)//50),1]))
            if d < bd: bd = d; best = i
        if bd <= 12: cl[lab==lid] = best+1
    meta[key] = {}
    for i,pose in enumerate(poses):
        m = (cl==i+1)
        # dilata di 2 celle
        for _ in range(2):
            m2 = m.copy(); m2[1:] |= m[:-1]; m2[:-1] |= m[1:]; m2[:,1:] |= m[:,:-1]; m2[:,:-1] |= m[:,1:]; m = m2
        mfull = np.array(Image.fromarray((m*255).astype(np.uint8)).resize((al.shape[1], al.shape[0]), Image.NEAREST)) > 0
        out = a.copy()
        out[...,3] = np.where(mfull, al, 0)
        # corpo pieno: alfa quasi piena → piena; pulizia dei pixel quasi trasparenti
        A = out[...,3].astype(int)
        A = np.where(A > 236, 255, A); A = np.where(A < 10, 0, A)
        out[...,3] = A
        ys_, xs_ = np.nonzero(A > 10)
        y0,y1,x0,x1 = ys_.min(), ys_.max()+1, xs_.min(), xs_.max()+1
        pad = 6
        y0=max(0,y0-pad); x0=max(0,x0-pad); y1=min(al.shape[0],y1+pad); x1=min(al.shape[1],x1+pad)
        crop = Image.fromarray(out[y0:y1, x0:x1])
        # pixel trasparenti: colore del bordo, niente aloni colorati nel filtraggio
        c = np.array(crop); t = c[...,3] < 10
        c[t,0:3] = 0
        crop = Image.fromarray(c)
        # massimo 700 px di altezza
        sc = min(1, 700/crop.height)
        if sc < 1: crop = crop.resize((round(crop.width*sc), round(crop.height*sc)), Image.LANCZOS)
        # base: riga più bassa con contenuto pieno (i piedi)
        aa = np.array(crop)[...,3]
        rows = np.nonzero((aa > 128).sum(1) > 3)[0]
        foot = int(rows.max()) if len(rows) else crop.height-1
        crop.save(f'{outdir}/{key}_{pose}.webp', 'WEBP', quality=88, method=6)
        meta[key][pose] = {'size':[crop.width, crop.height], 'foot': foot, 'scale': round(sc, 4)}
        print(key, pose, crop.size, 'foot', foot)
json.dump(meta, open(outdir+'/meta.json','w'), indent=1)
