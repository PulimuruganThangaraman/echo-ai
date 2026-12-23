const n = (key, label, unit = '') => ({ key, label: unit ? `${label} (${unit})` : label, type: 'number' })
const t = (key, label) => ({ key, label })
const s = (key, label, options = ['Normal', 'Abnormal', 'Not visualised', 'Not applicable']) => ({ key, label, type: 'select', options, addable: true })

export const echoSections = [
  {
    title: 'Position, situs and connections',
    fields: [
      s('cardiacPosition', 'Cardiac position', ['Normal', 'Abnormal', 'Not visualised', 'Not applicable', 'Levocardia', 'Dextrocardia', 'Mesocardia', 'Dextroposed']),
      s('situs', 'Situs', ['Normal', 'Abnormal', 'Not visualised', 'Not applicable', 'Solitus', 'Inversus', 'Ambiguous']),
      s('systemicVenous', 'Systemic venous connection'),
      s('pulmonaryVenous', 'Pulmonary venous connection'),
      s('avConnection', 'Atrio-ventricular connection'),
      s('vaConnection', 'Ventriculo-arterial connection'),
      s('cardiacAxis', 'Cardiac axis', ['Normal', 'Increased', 'Reduced']),
    ],
  },
  {
    title: 'Atria and septa',
    fields: [
      s('atria', 'Atria'),
      s('interatrialSeptum', 'Interatrial septum'),
      s('foramenOvale', 'Foramen ovale'),
      s('interventricularSeptum', 'Interventricular septum'),
    ],
  },
  {
    title: 'Valves',
    fields: [
      s('tricuspidValve', 'Tricuspid valve'),
      s('tricuspidRegurgitation', 'TR', ['Absent', 'Present']),
      s('mitralValve', 'Mitral valve'),
      s('mitralRegurgitation', 'MR', ['Absent', 'Present']),
      s('aorticValve', 'Aortic valve'),
      s('aorticRegurgitation', 'AR', ['Absent', 'Present']),
      s('aorticStenosis', 'AS', ['Absent', 'Present']),
      s('pulmonaryValve', 'Pulmonary valve'),
      s('pulmonaryRegurgitation', 'PR', ['Absent', 'Present']),
      s('pulmonaryStenosis', 'PS', ['Absent', 'Present']),
    ],
  },
  {
    title: 'Ventricles and function',
    fields: [
      s('rightVentricle', 'Right ventricle'),
      s('rvContractility', 'RV contractility', ['Normal', 'Reduced']),
      s('leftVentricle', 'Left ventricle'),
      s('lvContractility', 'LV contractility', ['Normal', 'Reduced']),
      s('wallMotion', 'Regional wall motion'),
      s('diastolicFunction', 'Diastolic function'),
    ],
  },
  {
    title: 'Great Arteries & Outflow Tracts',
    fields: [
      s('greatArteryRelationship', 'Great artery relationship'),
      s('ascendingAorta', 'Ascending aorta'),
      s('mainPulmonaryArtery', 'Main pulmonary artery'),
      s('branchPulmonaryArteries', 'Branch pulmonary arteries'),
      s('coronaries', 'Coronaries'),
    ],
  },
  {
    title: 'Aortic & Ductal Arches',
    fields: [
      { ...s('aorticArch', 'Aortic arch'), sideKey: 'aorticSide', sideLabel: 'Aortic side', sideOptions: ['Left', 'Right'] },
      s('aorticArchSide', 'Aortic arch side', ['Right', 'Left']),
      s('rightSubclavianArtery', 'Right subclavian artery'),
      { ...s('ductusArteriosus', 'Ductus arteriosus'), sideKey: 'ductusArteriosusSide', sideLabel: 'Ductus arteriosus side', sideOptions: ['Left', 'Right'] },
    ],
  },
  {
    title: 'Pericardium & Effusions',
    fields: [
      s('pericardium', 'Pericardial Effusion', ['Absent', 'Present']),
      s('pleuralEffusion', 'Pleural effusion', ['Absent', 'Present']),
    ],
  },
]

export const adult2D = [
  n('aoAnnulusD','Ao annulus diameter diastole','cm'),n('aoAnnulusS','Ao annulus diameter systole','cm'),n('aorticRoot','Aortic root','cm'),n('ascendingAo','Ascending aorta','cm'),n('la','LA dimension','cm'),n('laVolume','LA volume','ml'),n('laVolumeIndex','LA volume index','ml/m²'),
  n('lvotD','LVOT diameter diastole','cm'),n('lvotS','LVOT diameter systole','cm'),n('aoAreaVti','AoV area continuity VTI','cm²'),n('aoAreaVmax','AoV area continuity Vmax','cm²'),n('aoAreaPlanimetry','AoV area planimetry','cm²'),
  n('mvAreaPlanimetry','MV area planimetry','cm²'),n('tvAnnulus','Tricuspid annulus','cm'),n('pvAnnulus','Pulmonary annulus','cm'),n('mpa','Main pulmonary artery','cm'),n('rpa','Right pulmonary artery','cm'),n('lpa','Left pulmonary artery','cm'),
  n('lvedd','LVEDD','cm'),n('lvesd','LVESD','cm'),n('ivs','IVS','cm'),n('pw','Posterior wall','cm'),n('lvVolD4C','LV volume diastole A4C','ml'),n('lvVolS4C','LV volume systole A4C','ml'),n('lvef4C','LVEF A4C','%'),n('fac4C','LV FAC A4C','%'),
  n('lvVolD2C','LV volume diastole A2C','ml'),n('lvVolS2C','LV volume systole A2C','ml'),n('lvef2C','LVEF A2C','%'),n('fac2C','LV FAC A2C','%'),n('biplaneEf','Biplane LVEF','%'),n('fractionalShortening','Fractional shortening','%'),
  n('rvBasal','RV basal diameter','cm'),n('rvMid','RV mid diameter','cm'),n('rvLength','RV length','cm'),n('raArea','RA area','cm²'),n('tapSe','TAPSE','mm'),n('ivcDiameter','IVC diameter','cm'),n('ivcCollapse','IVC collapse','%'),
]

export const mMode = [
  n('rvidD','RVID diastole','cm'),n('ivsD','IVS diastole','cm'),n('lvidD','LVID diastole','cm'),n('lvpwD','LVPW diastole','cm'),n('ivsS','IVS systole','cm'),n('lvidS','LVID systole','cm'),n('lvpwS','LVPW systole','cm'),
  n('edv','EDV','ml'),n('esv','ESV','ml'),n('efTeich','EF Teichholz','%'),n('fsMmode','Fractional shortening','%'),n('lvMass','LV mass','g'),n('lvMassIndex','LV mass index','g/m²'),n('rwt','Relative wall thickness'),
  n('aoCuspSep','Aortic cusp separation','cm'),n('aoDiamS','Aortic diameter systole','cm'),n('aoDiamD','Aortic diameter diastole','cm'),n('laDiamS','LA diameter systole','cm'),n('laDiamD','LA diameter diastole','cm'),n('paDiam','Pulmonary artery diameter','cm'),
  n('mvEpss','MV EPSS','mm'),n('mvDeExcursion','MV DE excursion','mm'),n('mvDeSlope','MV DE slope','mm/s'),n('mvEfSlope','MV EF slope','mm/s'),n('mapSe','MAPSE','mm'),n('tapSeM','TAPSE','mm'),
]

export const adultDoppler = [
  n('avVmax','AoV Vmax','m/s'),n('avVti','AoV VTI','cm'),n('avMeanGrad','AoV mean gradient','mmHg'),n('avPeakGrad','AoV peak gradient','mmHg'),n('lvotVmax','LVOT Vmax','m/s'),n('lvotVti','LVOT VTI','cm'),n('lvotMeanGrad','LVOT mean gradient','mmHg'),n('lvotPeakGrad','LVOT peak gradient','mmHg'),n('strokeVolume','Stroke volume','ml'),n('cardiacOutput','Cardiac output','L/min'),
  n('mvE','MV E','m/s'),n('mvA','MV A','m/s'),n('eaRatio','E/A ratio'),n('decel','E deceleration time','ms'),n('mvVmax','MV Vmax','m/s'),n('mvMeanGrad','MV mean gradient','mmHg'),n('mvPeakGrad','MV peak gradient','mmHg'),n('mvPht','MV PHT','ms'),n('mvAreaPht','MV area by PHT','cm²'),
  n('septalEPrime',"Septal e'",'cm/s'),n('lateralEPrime',"Lateral e'",'cm/s'),n('averageEPrime',"Average e'",'cm/s'),n('eByE',"Average E/e'"),n('septalSPrime',"Septal s'",'cm/s'),n('lateralSPrime',"Lateral s'",'cm/s'),
  n('trVmax','TR Vmax','m/s'),n('trPeakGrad','TR peak gradient','mmHg'),n('rap','Estimated RA pressure','mmHg'),n('rvsp','Estimated RVSP','mmHg'),n('tvE','TV E','m/s'),n('tvA','TV A','m/s'),n('tvEaRatio','TV E/A ratio'),n('rvSPrime',"RV s'",'cm/s'),
  n('pvVmax','PV Vmax','m/s'),n('pvMeanGrad','PV mean gradient','mmHg'),n('pvPeakGrad','PV peak gradient','mmHg'),n('prEnd','PR end diastolic velocity','m/s'),n('mpaPressure','Estimated PA pressure','mmHg'),
  n('pulmS','Pulmonary vein S','m/s'),n('pulmD','Pulmonary vein D','m/s'),n('pulmAr','Pulmonary vein Ar','m/s'),n('sdRatio','Pulmonary vein S/D ratio'),n('heartRate','Heart rate','bpm'),
]

export const pisa = [n('mrRadius','MR PISA radius','cm'),n('mrAliasing','MR aliasing velocity','cm/s'),n('mrPeakVelocity','MR peak velocity','m/s'),n('mrVti','MR VTI','cm'),n('mrEroa','MR EROA','cm²'),n('mrRegVol','MR regurgitant volume','ml'),n('mrRegFraction','MR regurgitant fraction','%'),n('arRadius','AR PISA radius','cm'),n('arAliasing','AR aliasing velocity','cm/s'),n('arPeakVelocity','AR peak velocity','m/s'),n('arVti','AR VTI','cm'),n('arEroa','AR EROA','cm²'),n('arRegVol','AR regurgitant volume','ml')]

export const aortic = [n('aorticAnnulus','Aortic annulus','mm'),n('aorticRootMm','Aortic root','mm'),n('sinotubularJunction','Sinotubular junction','mm'),n('ascendingAortaMm','Ascending aorta','mm'),n('transverseArch','Transverse arch','mm'),n('aorticIsthmus','Aortic isthmus','mm'),n('aorticValveVmax','Peak velocity','m/s'),n('aorticPeakGradient','Peak gradient','mmHg'),n('aorticMeanGradient','Mean gradient','mmHg'),n('aorticValveArea','Valve area','cm²'),n('indexedValveArea','Indexed valve area','cm²/m²'),s('aorticMorphology','Valve morphology',['Tricuspid','Bicuspid','Unicuspid','Dysplastic','Not visualised']),s('archSide','Side of arch',['Left','Right','Double','Uncertain'])]

export const pediatricBiometry = [n('weight','Weight','kg'),n('height','Height','cm'),n('bsa','BSA','m²'),n('rvId','RVID','mm'),n('ivsD','IVS diastole','mm'),n('lvidD','LVID diastole','mm'),n('lvpwD','LVPW diastole','mm'),n('ivsS','IVS systole','mm'),n('lvidS','LVID systole','mm'),n('lvpwS','LVPW systole','mm'),n('aorticAnnulus','Aortic annulus','mm'),n('aorticSinus','Aortic sinus','mm'),n('stj','Sinotubular junction','mm'),n('ascendingAorta','Ascending aorta','mm'),n('arch','Aortic arch','mm'),n('isthmus','Aortic isthmus','mm'),n('mvAnnulus','Mitral annulus','mm'),n('tvAnnulus','Tricuspid annulus','mm'),n('pvAnnulus','Pulmonary annulus','mm'),n('mpa','Main pulmonary artery','mm'),n('rpa','Right pulmonary artery','mm'),n('lpa','Left pulmonary artery','mm'),n('la','LA dimension','mm'),n('ra','RA dimension','mm'),n('fractionalShortening','Fractional shortening','%'),n('ejectionFraction','Ejection fraction','%')]

export const pediatricDoppler = [n('mvE','MV E','m/s'),n('mvA','MV A','m/s'),n('mvEa','MV E/A'),n('tvE','TV E','m/s'),n('tvA','TV A','m/s'),n('tvEa','TV E/A'),n('avVmax','AoV Vmax','m/s'),n('avPeak','AoV peak gradient','mmHg'),n('pvVmax','PV Vmax','m/s'),n('pvPeak','PV peak gradient','mmHg'),n('trVmax','TR Vmax','m/s'),n('rvsp','RVSP','mmHg'),n('lvEt','LV ET','ms'),n('lvIvt','LV IVRT','ms'),n('lvIct','LV IVCT','ms'),n('lvMpi','LV MPI'),n('rvEt','RV ET','ms'),n('rvIvt','RV IVRT','ms'),n('rvIct','RV IVCT','ms'),n('rvMpi','RV MPI'),n('tapSe','TAPSE','mm'),n('rvFac','RV FAC','%')]

export const fetalBiometry = [
  // Excel field sequence: BPD, HC, AC, FL, EFW
  n('bpd', 'BPD', 'mm'),
  n('hc', 'Head circumference', 'mm'),
  n('ac', 'Abdominal circumference', 'mm'),
  n('fl', 'Femur length', 'mm'),
  n('efw', 'Estimated fetal weight', 'g'),
  n('heartArea', 'Heart area', 'cm²'),
  n('thoraxArea', 'Thorax area', 'cm²'),
  n('ctRatio', 'Cardiothoracic ratio'),
  n('cardiacCircumference', 'Cardiac circumference', 'cm'),
  n('thoracicCircumference', 'Thoracic circumference', 'cm'),
  // Right / Left Cardiac structures with Z-score support:
  n('tvAnnulus', 'Tricuspid valve annulus', 'mm'),
  n('mvAnnulus', 'Mitral valve annulus', 'mm'),
  n('tvMvRatio', 'TV/MV ratio'),
  n('pvAnnulus', 'Pulmonary valve annulus', 'mm'),
  n('avAnnulus', 'Aortic valve annulus', 'mm'),
  n('pvAvRatio', 'PV/AV ratio'),
  n('raWidth', 'Right atrial width', 'mm'),
  n('raLength', 'Right atrial length', 'mm'),
  n('laWidth', 'Left atrial width', 'mm'),
  n('laLength', 'Left atrial length', 'mm'),
  n('raLaRatio', 'RA/LA ratio'),
  n('rvWidth', 'Right ventricular width', 'mm'),
  n('rvLength', 'Right ventricular length', 'mm'),
  n('lvWidth', 'Left ventricular width', 'mm'),
  n('lvLength', 'Left ventricular length', 'mm'),
  n('rvLvRatio', 'RV/LV ratio'),
  n('mpa', 'Main pulmonary artery', 'mm'),
  n('ascendingAorta', 'Ascending aorta', 'mm'),
  n('mpaAoRatio', 'MPA/Ao ratio'),
  n('ductalArch3vt', 'Ductal arch-3VT', 'mm'),
  n('aorticArch3vt', 'Aortic arch-3VT', 'mm'),
  n('daAaRatio', 'DA/AA ratio'),
  n('aorticArchSag', 'Aortic arch-sag', 'mm'),
  n('aorticArchIsthmusSag', 'Aortic arch isthmus-sag', 'mm'),
]

export const fetalDoppler = [
  n('mvE', 'Mitral E', 'cm/s'),
  n('mvA', 'Mitral A', 'cm/s'),
  n('mvEaRatio', 'Mitral E/A ratio'),
  n('tvE', 'Tricuspid E', 'cm/s'),
  n('tvA', 'Tricuspid A', 'cm/s'),
  n('tvEaRatio', 'Tricuspid E/A ratio'),
  n('avVmax', 'Aortic valve Vmax', 'cm/s'),
  n('pvVmax', 'Pulmonary valve Vmax', 'cm/s'),
  n('ductusVmax', 'Ductus arteriosus Vmax', 'cm/s'),
  n('umbilicalPi', 'Umbilical artery PI'),
  n('umbilicalRi', 'Umbilical artery RI'),
  n('mcaPi', 'Middle cerebral artery PI'),
  n('mcaRi', 'Middle cerebral artery RI'),
  n('dvPi', 'Ductus venosus PI'),
  n('trVmax', 'TR Vmax', 'cm/s'),
  s('rhythm', 'Rhythm', ['Normal', 'Abnormal']),
]

export const mModeFields = [
  n('lvidD', 'LVID-d', 'mm'),
  n('lvidS', 'LVID-s', 'mm'),
  n('lvEf', 'LV EF', '%'),
  n('lvFs', 'LV FS', '%'),
  n('rvidD', 'RVID-d', 'mm'),
  n('rvidS', 'RVID-s', 'mm'),
  n('rvEf', 'RV EF', '%'),
  n('rvFs', 'RV FS', '%'),
  n('tapse', 'TAPSE', 'mm'),
]

export const lmpFields = [t('lmp','LMP'),t('edd','EDD'),n('gaWeeks','Gestational age – weeks'),n('gaDays','Days'),s('datingMethod','Dating method',['LMP','Ultrasound','Embryo transfer']),t('etDate','Embryo transfer date'),t('btDate','Blastocyst transfer date'),s('fetuses','Number of fetuses',['Single','Twins','Triplets','Four'])]

export const impressionFields = [
  { key: 'reportType', label: 'Type of report', type: 'select', options: ['Normal', 'Abnormal', 'Variant'] },
  t('firstLine', 'First line of report'),
  t('primaryConsultant', 'Primary consultant *'),
  t('secondConsultant', 'Second consultant (optional)'),
  s('auditDone', 'Audit done', ['No', 'Yes']),
  s('reportDone', 'Report done', ['In progress', 'Completed']),
  t('auditedBy', 'Audited by'),
  t('typedBy', 'Report typed by'),
]

// Adult & Pediatric Echo — EchoAI MOM (8 Dec) list. Dropdown options are exactly the
// "Options / Units" column; rows with no options there (Aorta, Pulmonary Valve) are free text.
const NORMAL_ABNORMAL = ['Normal', 'Abnormal']
export const adultEchoSections = [
  {
    title: 'Situs & Cardiac Connections',
    fields: [
      s('situs', 'Abdominal/Cardiac Situs', ['Solitus', 'Inversus', 'Ambiguous']),
      s('cardiacPosition', 'Cardiac Position', ['Levocardia', 'Dextrocardia', 'Mesocardia']),
      s('systemicVenous', 'Systemic Veins', NORMAL_ABNORMAL),
      s('pulmonaryVenous', 'Pulmonary Veins', NORMAL_ABNORMAL),
      s('atria', 'Atria (LA/RA)', NORMAL_ABNORMAL),
      s('atrialSeptum', 'Atrial Septum (Prim/Sec/Sinus)', ['Normal', 'Defective']),
      s('avJunction', 'AV Junction', ['Normal', 'Discordant', 'Concordant']),
    ],
  },
  {
    title: 'Valves & Ventricular Function',
    fields: [
      s('tricuspidValve', 'Tricuspid Valve', NORMAL_ABNORMAL),
      s('mitralValve', 'Mitral Valve', NORMAL_ABNORMAL),
      s('rightVentricle', 'RV Size & Contractility', NORMAL_ABNORMAL),
      s('leftVentricle', 'LV Size & Contractility', NORMAL_ABNORMAL),
      s('interventricularSeptum', 'Ventricular Septum', ['Intact', 'VSD Present']),
      s('vaConnection', 'Ventriculo-arterial Connection', ['Concordant', 'Discordant', 'DORV']),
      s('aorticValve', 'Aortic Valve', NORMAL_ABNORMAL),
      t('ascendingAorta', 'Aorta'),
      s('coronaries', 'Coronaries', NORMAL_ABNORMAL),
      t('pulmonaryValve', 'Pulmonary Valve'),
      s('mainPulmonaryArtery', 'Pulmonary Artery (Main)', ['Normal', 'Small', 'Hypoplastic']),
      s('branchPulmonaryArteries', 'Pulmonary Artery (Branches)', ['Normal', 'Small', 'Hypoplastic']),
      s('aorticArch', 'Aortic Arch', ['Normal', 'Left-sided', 'Right-sided', 'CoA']),
      s('pda', 'PDA', ['Present', 'Absent']),
    ],
  },
]

// MOM (8 Dec) Final Impression fields — "NORMAL SITUS, LEVOCARDIA" and "NO PAH, NO EFFUSION" are separate fields.
export const adultNormalImpressionLines = [
  'NORMAL SITUS',
  'LEVOCARDIA',
  'NORMAL ANATOMY',
  'NO DEFECTS/SHUNTS NOTED',
  'NORMAL VALVULAR FUNCTION',
  'NORMAL BIVENTRICULAR FUNCTION',
  'NO PAH',
  'NO EFFUSION',
]

// Reports saved before the split stored the combined lines.
const LEGACY_IMPRESSION_LINES = {
  'NORMAL SITUS, LEVOCARDIA': ['NORMAL SITUS', 'LEVOCARDIA'],
  'NO PAH, NO EFFUSION': ['NO PAH', 'NO EFFUSION'],
}
export const splitImpressionLines = (text) =>
  String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .flatMap((l) => LEGACY_IMPRESSION_LINES[l] || [l])
