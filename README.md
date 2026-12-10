# ⚔️ Path of Corgi

```text
                                                                 ...
                                              .**####-                        :*####*+
                                              -+#%%###%*-                   =*#######*:
                                              :*%%%#**#%#+-.             :-+*##*++*##+:
                                               +*#%#+--=++*##############*+=*====*##*=
                                                +#%#*=:-*########@#*######%#*+-==+##+:
                                                 =***+**++++#%%%#@%%%@%%%%#%%#**=++*-
                                                  +*++++===++*#%%@%%%#**######*+***-
                                                  :+##*=--=...=*%@%#*=:.:=***###*+:
                                                 +#%%%%%%***=-=#%@%%#*+*###@@@@@@%##.
                                                .###%%%%%%#+==*%%@@@%%%#*%@@@@@@@@%%#:
                                                =%%%#%%%##%%#*%#***@@%%%@@@%%%%%%%%%*.
                                                 =%#####+*++##-..::.*%###-+%###%%%%#=
                                       ..:--=++*#%%%%%%%#**+**=  ..:#%#*.:#%%###%%%#:
                              .:-=++++++++++++**##%%%%%@%#***++-:..:==::+%%%%%%%%%%#
                       .=***++++++++++++==-=+*+****%%%%%%%#++=-::--++-*%@@@@@%%%%%#.
                    .+****++++++++++++===--+*+*#**+++*###%##****++==+%@@@@@%%%%*+*#*
                  -*********+++++++=+==---=*+===*####*++++***#######%%%@%##***++*#%=
                :*##**##****++**++++===--=++==+==*######**+++++++++++**####***##%%%-
               =##****##*****+**++++==---+*+=+++=+*#%#%%#**++++++**##%%%@%@%##%%%%=
              .**##**####****++++++++=--=+*++******#######**++***#%%@@@@@@@@@%@@@%+
              =#*######*##**++++++++===--**+***#########******##%%%@@@@@@@@@@@@@@%+
              +#**###**###***++++++++==-=*+=+***#%##%%%########%%%@@@@@@@@@@@@%%##=
             .*#*********##****+++++++=-+*+=++**#%%%%%%%%%%%%%%%%%@@@@@@@@@@@@@%#*:
             :####*******###*****++++==--=====+**##%%%%##%%@%@@@%%@@@@@@@@@@@@@%#.
             :######*++****###******++=-++=-===++*#%%%#%###%%@@@@@@@@@@@@@@@@@%#.
             .*#***##*+++**####**+***++=+#*++++==+#%##########%@@@@%%%%@@@@@%#-
              +%#+++*##***##%%%%#*****++*%#++++++*###****######%%@@%%%%%%%#*.
              :#%*++**###%%%%%%%###******%%%##**###****#########%%%%%%%##+.
                ##*+**##%%%@%%%%%%%%#####%##%%%@@%*****#######%%%%%####*-
                 *#*==*#%%@@%@@@#: . .=#%%%%#%%@@%#*#########%%%%%#***-
                  +#+*######%%%%:      *%@@@%%%%%#############%%##%#.
                    =#%%%%%%%%@@*     +%@@@@@@%=  .:=--**###***##%#.
                     #%%###%%@@@@+  .#%@@@@@@@#           :****##%+
                     =##***#**%@@@@%+#%%%%%%%+            .****###%#*
                                ....  ..::::.               .........

```

> *« Dans les cryptes oubliées, les marais putrides et le creuset abyssal, un héros à pattes courtes forge sa légende à travers l'Atlas. »*

**Path of Corgi** est un **Hack & Slash Action-RPG Dark Fantasy isométrique en Voxel 3D**, inspiré de **Path of Exile**, réalisé avec **Vite + TypeScript + Three.js (Bloom sélectif + support MagicaVoxel `.vox`) + Web Audio API**.

## ✨ Fonctionnalités (v4)

- **Moteur Voxel PBR & Architecture Chunked (`16×16` Greedy Meshing)** :
  - **Micro-textures Pixel-Art PBR** générées procéduralement (`albedo` + `bumpMap` + `roughnessMap` en `NearestFilter`) pour les dalles, la maçonnerie, le bois, l'eau/boue et la lave animée ([VoxelTextures.ts](src/voxel/VoxelTextures.ts)).
  - **Baked Per-Vertex Ambient Occlusion** (occlusion ambiante pré-calculée aux coins des murs et bases de colonnes avec *diagonal flip* anti-artefacts) et **Greedy Meshing par chunks `16×16`** avec *distance culling* ([VoxelChunkMesher.ts](src/world/VoxelChunkMesher.ts)).
  - **Kitbashing & Densité** : arches gothiques à herse, gravats, ossements & crânes, tonneaux cerclés de fer, monolithes d'obsidienne runiques, météo atmosphérique par biome (pluie, braises, poussière) et **Post-Processing Bloom** sélectif + support natif **MagicaVoxel `.vox`** ([VoxLoader.ts](src/voxel/VoxLoader.ts)).
- **Grands Donjons Procéduraux (`80×80` tuiles · 13 salles) & Minimap Tactique** :
  - **Acte I** : *La Crypte Oubliée* (Boss : *Malakai*) · **Acte II** : *Les Marais des Déchus* (Boss : *Gor'gath*) · **Acte III** : *Le Creuset Abyssal* (Boss : *Malphor*) · **Atlas Infini (Tier 1, 2, 3…)** avec modificateurs aléatoires.
  - Minimap glissante centrée sur le Corgi avec boussole crâne rouge vers le Boss et activation spatiale des monstres pour rester fluide à 60 FPS.
  - **Événements en salle** : *Coffres-Forts* (embuscade + pluie de loot), *Brèches du Néant* (vagues chronométrées) et *Autels de Frénésie*.
- **Campement des Exilés & Repaire (Hideout)** : hub sûr avec **Forge-Toutou** (achat d'Orbes du Chaos, Gemmes de Support, paris Rare/Unique et Parchemins de Respec) et **Portail de Campagne / Dispositif de l'Atlas Infini**.
- **4 Classes de Départ & Arbre de Passifs PoE (`P`)** : *Templier du Chenil*, *Maraudeur de Fer*, *Rôdeur des Terres*, *Sorcier Runique* — arbre interconnecté avec 4 origines, 16 Notables et 6 Keystones.
- **Gemmes de Compétences & Gemmes de Support (`G`)** : 2 emplacements de support par compétence (`LMB`, `RMB`, `E`, `R`) avec 8 Gemmes de Support (*Projectiles Multiples*, *Chaîne d'Éclairs*, *Zone Étendue*, *Vol de Vie*, *Foudre Ajoutée*, *Écho de Combat*, *Frénésie Rapide*, *Brutalité*).
- **Double Contrôle & Interface ARPG** : bascule libre entre **ZQSD / WASD** et **Clic PoE** (clic gauche pour se déplacer/attaquer, `Shift` pour attaquer sur place), surbrillance de l'ennemi survolé + barre de cible, 6 emplacements d'équipement, sac de 24 places, flacons rechargeables (`1`, `2`, `3`) et artisanat aux **Orbes du Chaos**.

## 🎮 Contrôles

| Action | Touche (AZERTY / QWERTY) |
| :--- | :--- |
| **Déplacement** | `ZQSD` / `WASD` ou mode **Clic PoE** |
| **Compétences** | `Clic Gauche` · `Clic Droit` · `E` / `A` · `R` |
| **Zoomies (Dash + i-frames)** | `Espace` |
| **Flacons (Vie / Mana / Vif-Argent)** | `1` · `2` · `3` |
| **Ramasser / Interagir (PNJ, Coffre, Brèche)** | `F` ou clic sur l'étiquette |
| **Gemmes de Support** | `G` |
| **Inventaire** | `I` ou `Tab` |
| **Arbre de compétences passives** | `P` ou `T` |
| **Retour au Camp / Hideout** | `B` |

## 🚀 Lancer en local

```bash
npm install
npm run dev
```
