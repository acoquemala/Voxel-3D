import math,numpy as np,trimesh
from manifold3d import Manifold as Mf, CrossSection as C, JoinType as J
def rect(w,h,r):
    return C.square((w-2*r,h-2*r),True).offset(r,J.Round,2,48)
def save(m,n):
    k=m.to_mesh();t=trimesh.Trimesh(k.vert_properties[:,:3],k.tri_verts);t.apply_translation(-np.array([t.bounds.mean(0)[0],t.bounds.mean(0)[1],t.bounds[0][2]]))
    assert t.is_watertight,n
    t.export(n+'.stl');print(n,t.extents.round(1),round(t.volume/1000,1),'cm3',len(m.decompose()))
# suporte: perfil deitado, sem suportes
def bar(a,b,w): # segmento com pontas redondas
    d=math.dist(a,b);g=math.degrees(math.atan2(b[1]-a[1],b[0]-a[0]))
    return (C.square((d,w)).translate((0,-w/2))+C.circle(w/2,48)+C.circle(w/2,48).translate((d,0))).rotate(g).translate(a)
p=bar((-5,0),(85,0),5)+bar((14,0),(48,88),5)+bar((-5,0),(-10,16),5)+bar((85,0),(38,62),5)
p=p.offset(3,J.Round,2,48).offset(-3,J.Round,2,48)
s=Mf.extrude(p,70); s=s-Mf.extrude(C([[(2.6,24),(22,24),(22,57.4),(2.6,38)]]),19).transform([[0,0,1,-20],[1,0,0,0],[0,1,0,0]])
save(s,'suporte-celular')
# cabos
b=Mf.extrude(rect(100,28,5),14)
for i in range(5):
    x=-40+i*20
    cut=(C.circle(3.6,48).translate((0,7.5))+C.square((4.2,12)).translate((-2.1,7.5)))
    b-=Mf.extrude(cut,60).translate((0,0,-30)).rotate((90,0,0)).translate((x,0,0))
save(b,'organizador-cabos')
hexa=lambda r:C([[ (r*math.cos(math.radians(60*k+30)),r*math.sin(math.radians(60*k+30))) for k in range(6)]])
R=47.5;ring=C.circle(R,128)-C.circle(R-4,128);grid=C()
for i in range(-9,10):
    for j in range(-9,10):
        grid+=hexa(5).translate((11*(i+j/2),11*j*math.sqrt(3)/2))
plate=(C.circle(R-3,128)-grid)
save(Mf.extrude(plate,3)+Mf.extrude(ring,6),'porta-copos')
# vaso
oct_=lambda r:C.circle(r,9)
H=120
def body(r,z0): 
    a=Mf.extrude(oct_(r),60,60,30,(1.32,1.32))
    u=Mf.extrude(oct_(r*1.32),60,60,30,(.78,.78)).rotate((0,0,30)).translate((0,0,60))
    return a+u
v=body(30,0)-(body(28.2,0)^Mf.cube((300,300,200),True).translate((0,0,102.4)))-Mf.extrude(oct_(28.2*1.32*.78),5).rotate((0,0,60)).translate((0,0,119.5))
save(v,'vaso-facetado')
# canetas
o=C();inn=[]
hs=[(0,0,95),(43,0,75),(21.5,43*math.sqrt(3)/2,55)]
m=Mf()
for x,y,h in hs: m+=Mf.extrude(hexa(26),h).translate((x,y,0))
for x,y,h in hs: m-=Mf.extrude(hexa(22.6),120).translate((x,y,2.4))
save(m,'porta-canetas')
