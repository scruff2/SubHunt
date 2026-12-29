// Battlegrounds. Units are metres, y = 0 is the surface and depth is negative y.
//   shelves:  shallow plateaus where coral grows
//   trenches: deep channels, as centre-line points [x, z]
//   mounts:   seamounts; `cave` hollows a chamber with a tunnel at each angle (degrees)
//   sandbars: soft banks just under the surface that ground a careless sub, as [x, z] points
//   tunnels:  extra passages through solid rock, as points [x, y, z]
export const MAPS = [
  {
    id: 'coral', name: 'Coral Shelf', seed: 4107, base: -122,
    blurb: 'Wide reefs to hide in, cut by a winding trench.',
    shelves: [
      { x: -300, z: 270, r: 260, top: -48 },
      { x: 250, z: -340, r: 220, top: -54 },
    ],
    sandbars: [
      { pts: [[-450, 130], [-330, 170], [-215, 285]], width: 72, top: -11 },
      { pts: [[-380, 430], [-250, 445], [-150, 400]], width: 66, top: -13 },
      { pts: [[120, -290], [215, -235], [350, -250]], width: 70, top: -11 },
    ],
    trenches: [{ pts: [[-600, -330], [-290, -200], [20, -90], [170, 110], [320, 320], [400, 600]], width: 78, floor: -240 }],
    mounts: [
      { x: -60, z: 110, r: 175, top: -20, cave: { y: -92, r: 16, chamber: 31, angles: [20, 150, 265] } },
      { x: 350, z: 20, r: 165, top: -30, cave: { y: -94, r: 15, chamber: 27, angles: [80, 250] } },
      { x: -330, z: -400, r: 130, top: -52 },
    ],
    tunnels: [{ r: 14, pts: [[-60, -92, 110], [10, -130, 45], [75, -178, -10], [95, -190, 12]] }],
  },
  {
    id: 'blackwater', name: 'Blackwater Trench', seed: 9203, base: -138,
    blurb: 'A crushing abyss splits the map. A rock gate blocks the middle.',
    shelves: [
      { x: -80, z: 430, r: 190, top: -50 },
      { x: 80, z: -430, r: 190, top: -50 },
    ],
    sandbars: [
      { pts: [[-215, 400], [-90, 350], [40, 375]], width: 70, top: -11 },
      { pts: [[215, -400], [90, -350], [-40, -375]], width: 70, top: -11 },
      { pts: [[-480, 330], [-420, 420]], width: 95, top: -22 },
      { pts: [[480, -330], [420, -420]], width: 95, top: -22 },
    ],
    trenches: [{ pts: [[-620, 70], [-300, -40], [0, 20], [300, -40], [620, 50]], width: 140, floor: -286 }],
    mounts: [
      { x: 0, z: 20, r: 190, top: -96, cave: { y: -205, r: 19, chamber: 34, angles: [88, 272] } },
      { x: -290, z: 250, r: 160, top: -34, cave: { y: -104, r: 15, chamber: 27, angles: [30, 200] } },
      { x: 290, z: -250, r: 160, top: -34, cave: { y: -104, r: 15, chamber: 27, angles: [210, 20] } },
      { x: 330, z: 290, r: 120, top: -72 },
      { x: -330, z: -290, r: 120, top: -72 },
    ],
    tunnels: [
      { r: 14, pts: [[-290, -104, 250], [-270, -140, 160], [-250, -190, 60], [-245, -205, 0]] },
      { r: 14, pts: [[290, -104, -250], [270, -140, -160], [250, -190, -70], [245, -205, -20]] },
    ],
  },
  {
    id: 'cathedral', name: 'Cathedral Seamounts', seed: 7741, base: -160,
    blurb: 'Five hollow mountains. Every one has a way through.',
    shelves: [
      { x: 0, z: 460, r: 160, top: -50 },
      { x: 0, z: -460, r: 160, top: -50 },
    ],
    sandbars: [
      { pts: [[-110, 410], [0, 375], [110, 405]], width: 68, top: -11 },
      { pts: [[110, -410], [0, -375], [-110, -405]], width: 68, top: -11 },
    ],
    trenches: [
      { pts: [[-620, 30], [-420, -10], [-230, 0]], width: 80, floor: -262 },
      { pts: [[230, 0], [420, 10], [620, -30]], width: 80, floor: -262 },
    ],
    mounts: [
      { x: 0, z: 0, r: 235, top: -16, cave: { y: -122, r: 18, chamber: 42, angles: [10, 100, 190, 280] } },
      { x: -290, z: 260, r: 150, top: -48, cave: { y: -124, r: 15, chamber: 26, angles: [120, 330] } },
      { x: 290, z: -260, r: 150, top: -48, cave: { y: -124, r: 15, chamber: 26, angles: [300, 150] } },
      { x: 290, z: 260, r: 150, top: -60, cave: { y: -126, r: 15, chamber: 25, angles: [230, 60] } },
      { x: -290, z: -260, r: 150, top: -60, cave: { y: -126, r: 15, chamber: 25, angles: [50, 240] } },
    ],
    tunnels: [],
  },
];
