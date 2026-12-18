import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { materials } from './Vegetation.js';
import { runeTexture } from '../entities/props.js';

const deck = z => 0.32 - 0.016 * (z - 12) ** 2;

/** Scenografia della palude. Riunisce gli elementi fissi per materiale. */
export class Marsh {
  constructor(level) {
    this.level = level;
    this.group = new THREE.Group();
    this.time = this.sunrise = this.rise = 0;
    this.lastStep = new THREE.Vector3();
    this.secrets = {};
    const { rockMat, barkMat } = materials();
    const stone = rockMat.clone();
    stone.color.set(0x9caeac);
    const gold = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.15, 0.27) });
    const teal = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.13, 1.7, 1.28) });
    const batches = new Map();
    const add = (mat, geo, x, y, z, tilt = 0) => {
      if (!batches.has(mat)) batches.set(mat, []);
      batches.get(mat).push(geo.rotateZ(tilt).translate(x, y, z));
    };
    const tube = (points, radius) => new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), 16, radius, 7);
    const pillar = (x, z, h, tilt) => {
      add(stone, new THREE.CylinderGeometry(.55,.78,h + 1,8), x,h/2-.5,z,tilt);
      add(stone, new THREE.BoxGeometry(1.6,.45,1.6), x-h*tilt/2,h,z,tilt);
      add(teal, new THREE.CylinderGeometry(.59,.59,.07,8), x-h*tilt/2,h-.45,z,tilt);
    };
    for (const sign of [-1,1]) {
      for (let i=0;i<4;i++) {
        pillar(sign*(6.5+i*2.7),-31+i*2,9-i*1.7,sign*.08);
        pillar(13+sign*(4+i*.6),-4-i*3,2+i%3*1.5,sign*.17);
      }
      for (const z of [7,17]) pillar(2.85*sign,z,z===17?2:3.3,sign*.09);
      for (let i=0;i<7;i++) {
        const x=-13+sign*(3+i*.55), z=-3-i*.65;
        add(barkMat,tube([[x+sign*3,-1,z],[x,2,z],[x-sign*1.4,6,z-1],
          [-13+sign*.2,7+i*.35,z-2],[-13-sign*3,9,z-2]],.34+i*.046),0,0,0);
        add(barkMat,tube([[x,3,z],[x-sign,1,z+1],[x-sign*2,0,z+3]],.28),0,0,0);
      }
    }
    // Arco spezzato del santuario e volta della grotta.
    for(let i=0;i<15;i++) {
      const a=i*Math.PI/14;
      if (i!==5 && i!==6) add(stone,new THREE.BoxGeometry(1.5,2,2),
        6.5*Math.cos(a),8.9+6.5*Math.sin(a),-31,a-Math.PI/2);
      add(stone,new THREE.DodecahedronGeometry(2.45),-14+6*Math.cos(a),5*Math.sin(a),-17);
    }
    for (let i=0;i<125;i++) {
      const x=(i%2?1:-1)*(2.6+Math.sin(i*12.23)**2*4.5)+[0,-13,13,0,0][i%5];
      const z=24-i*.39, y=level.terrain.heightAt(x,z);
      const h=.19+.36*Math.sin(i*11)**2;
      add(barkMat,new THREE.CylinderGeometry(.045,.09,h,6),x,y+h/2,z);
      add(i%4?teal:gold,new THREE.SphereGeometry(h*.56,8,4,0,Math.PI*2,0,1.52),x,y+h,z);
      for(let j=-1;j<2;j++) add(barkMat,new THREE.ConeGeometry(.05,h*2.8,4),x+.5+j*.09,y+h,z,j*.23);
    }
    for (const [mat,parts] of batches) {
      const mesh = new THREE.Mesh(mergeGeometries(parts.map(p => p.index ? p.toNonIndexed() : p)),mat);
      mesh.castShadow = mesh.receiveShadow = mat.isMeshStandardMaterial === true;
      this.group.add(mesh);
    }
    this.bridge = new THREE.Group();
    for(let i=-5;i<=5;i++) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(3.4,.48,.98),stone);
      slab.position.set(0,deck(12+i)-.25,12+i);
      slab.rotation.y = Math.sin(i)*.035;
      slab.receiveShadow = true;
      for(const sign of [-1,1]) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(.06,.03,.93),gold);
        trim.position.set(sign*1.49,.25,0);
        slab.add(trim);
      }
      this.bridge.add(slab);
    }
    this.group.add(this.bridge);
    for(const [key,x,y,z,glyph] of [['bridge',0,1.3,13,'sight'],['roots',-13,2,-4,'tree'],
      ['ruins',13,2,-5,'water'],['cave',-7,1.7,-10,'sight']]) {
      const rune = new THREE.Sprite(new THREE.SpriteMaterial({map:runeTexture(glyph),
        color:gold.color,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
      rune.position.set(x,y,z);
      rune.scale.setScalar(2.2);
      this.secrets[key] = rune;
      this.group.add(rune);
    }
    const moon = new THREE.Mesh(new THREE.SphereGeometry(6,32,20),
      new THREE.MeshBasicMaterial({color:0xd9ffff,fog:false}));
    moon.position.set(11,17,-93);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({map:level.world.sprites.soft,
      color:0x9befff,blending:THREE.AdditiveBlending,fog:false,depthWrite:false}));
    halo.scale.setScalar(45);
    moon.add(halo);
    this.group.add(moon);
    this.update(0);
  }

  restore(step, choices) {
    this.reveal('bridge');
    this.rise = 1;
    for (const id of choices.fork || []) this.reveal(id);
    if (step === 'boss') this.reveal('cave');
  }

  reveal(id) {
    this.secrets[id].userData.found = true;
    if (id === 'bridge') this.level.terrain.bridge = deck;
  }

  update(dt) {
    this.time += dt;
    const hero = this.level.world.alf?.position;
    if (hero && hero.distanceToSquared(this.lastStep) > 0.48) {
      this.lastStep.copy(hero);
      const water = this.level.terrain.waterLevelAt(hero.x,hero.z);
      if (hero.y < water) {
        this.level.world.fx.glow.burst(10, () => ({
          pos: hero.clone().setY(water),
          vel: new THREE.Vector3(Math.random()*2-1,1+Math.random()*1.7,Math.random()*2-1),
          gravity: 8, life: .45, size: .06, sizeEnd: .01, color: [.26,1.3,1.6],
        }));
      }
    }
    const g = this.level.world;
    const sight = g.spells?.isActive('sight');
    for (const [id,rune] of Object.entries(this.secrets)) {
      rune.visible = !!sight && (rune.userData.found || id === 'bridge');
      rune.position.y += dt*.24*Math.cos(this.time*2);
      if (id === 'cave' && rune.userData.found && hero?.z < -6 && hero.z > -13) {
        rune.visible = true;
        rune.material.opacity = sight ? 1 : .45;
      }
    }
    if (this.secrets.bridge.userData.found) this.rise = Math.min(1,this.rise+dt*.75);
    this.bridge.position.y = -1.6*(1-THREE.MathUtils.smoothstep(this.rise,0,1));
    if (this.dawn) {
      this.sunrise = Math.min(1,this.sunrise+dt*.22);
      this.level.atmosphere.sun.color.lerp(new THREE.Color(0xffc079),dt);
      g.scene.fog.color.lerp(new THREE.Color(0xb88772),dt*.7);
      this.level.atmosphere.sun.intensity = 1.85+this.sunrise*2;
    }
  }
}
