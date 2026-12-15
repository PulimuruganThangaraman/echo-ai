// Curated real ICD-10 codes for Adult, Pediatric, and Fetal Echocardiography
export const ICD10_CARDIAC_CODES = [
  // Congenital malformations of cardiac chambers and connections (Q20)
  { code: 'Q20.0', description: 'Common arterial trunk (Truncus arteriosus)', keywords: 'truncus arteriosus conotruncal' },
  { code: 'Q20.1', description: 'Double outlet right ventricle (DORV)', keywords: 'dorv double outlet right ventricle' },
  { code: 'Q20.2', description: 'Double outlet left ventricle (DOLV)', keywords: 'dolv double outlet left ventricle' },
  { code: 'Q20.3', description: 'Discordant ventriculoarterial connection (Transposition of great arteries / TGA)', keywords: 'tga transposition great arteries d-tga' },
  { code: 'Q20.4', description: 'Double inlet ventricle (Single ventricle)', keywords: 'single ventricle double inlet' },
  { code: 'Q20.5', description: 'Discordant atrioventricular connection (Corrected transposition / ccTGA)', keywords: 'cctga l-tga corrected transposition' },
  { code: 'Q20.6', description: 'Isomerism of atrial appendages', keywords: 'heterotaxy isomerism atrial situs' },

  // Congenital malformations of cardiac septa (Q21)
  { code: 'Q21.0', description: 'Ventricular septal defect (VSD)', keywords: 'vsd ventricular septal defect perimembranous muscular' },
  { code: 'Q21.1', description: 'Atrial septal defect (ASD)', keywords: 'asd atrial septal defect ostium secundum' },
  { code: 'Q21.2', description: 'Atrioventricular septal defect (AVSD / AV canal)', keywords: 'avsd av canal endocardial cushion' },
  { code: 'Q21.3', description: 'Tetralogy of Fallot (TOF)', keywords: 'tof tetralogy fallot overriding aorta' },
  { code: 'Q21.4', description: 'Aortopulmonary septal defect (AP window)', keywords: 'aortopulmonary window' },
  { code: 'Q21.8', description: 'Other congenital malformations of cardiac septa', keywords: 'septal defect' },

  // Congenital malformations of pulmonary and tricuspid valves (Q22)
  { code: 'Q22.0', description: 'Pulmonary valve atresia', keywords: 'pulmonary atresia' },
  { code: 'Q22.1', description: 'Congenital pulmonary valve stenosis', keywords: 'pulmonary stenosis ps' },
  { code: 'Q22.2', description: 'Congenital pulmonary valve insufficiency', keywords: 'pulmonary regurgitation insufficiency' },
  { code: 'Q22.4', description: 'Congenital tricuspid stenosis / atresia', keywords: 'tricuspid atresia stenosis' },
  { code: 'Q22.5', description: 'Ebstein anomaly', keywords: 'ebstein tricuspid displacement' },
  { code: 'Q22.6', description: 'Hypoplastic right heart syndrome', keywords: 'hrhs hypoplastic right heart' },

  // Congenital malformations of aortic and mitral valves (Q23)
  { code: 'Q23.0', description: 'Congenital stenosis of aortic valve', keywords: 'aortic stenosis bicuspid' },
  { code: 'Q23.1', description: 'Congenital insufficiency of aortic valve (Bicuspid aortic valve)', keywords: 'bicuspid aortic valve insufficiency regurgitation' },
  { code: 'Q23.2', description: 'Congenital mitral stenosis', keywords: 'mitral stenosis congenital' },
  { code: 'Q23.3', description: 'Congenital mitral insufficiency', keywords: 'mitral regurgitation insufficiency' },
  { code: 'Q23.4', description: 'Hypoplastic left heart syndrome (HLHS)', keywords: 'hlhs hypoplastic left heart' },

  // Other congenital malformations of heart & great arteries (Q24 - Q26)
  { code: 'Q24.0', description: 'Dextrocardia', keywords: 'dextrocardia cardiac position situs' },
  { code: 'Q24.2', description: 'Cor triatriatum', keywords: 'cor triatriatum' },
  { code: 'Q24.5', description: 'Malformation of coronary vessels', keywords: 'coronary anomaly alcapa' },
  { code: 'Q24.8', description: 'Other specified congenital malformations of heart', keywords: 'congenital heart diverticulum' },
  { code: 'Q25.0', description: 'Patent ductus arteriosus (PDA)', keywords: 'pda patent ductus arteriosus' },
  { code: 'Q25.1', description: 'Coarctation of aorta', keywords: 'coarctation aorta coa aortic arch' },
  { code: 'Q25.2', description: 'Atresia of aorta / Interrupted aortic arch', keywords: 'interrupted aortic arch atresia' },
  { code: 'Q25.4', description: 'Other congenital malformations of aorta (Right aortic arch / Vascular ring)', keywords: 'right aortic arch double aortic arch vascular ring' },
  { code: 'Q25.6', description: 'Stenosis of pulmonary artery', keywords: 'pulmonary artery stenosis branch pa' },
  { code: 'Q26.2', description: 'Total anomalous pulmonary venous connection (TAPVC)', keywords: 'tapvc tapvr pulmonary venous' },
  { code: 'Q26.3', description: 'Partial anomalous pulmonary venous connection (PAPVC)', keywords: 'papvc papvr scimitar' },
  { code: 'Q26.5', description: 'Anomalous portal/systemic venous connection (Persistent LSVC)', keywords: 'lsvc persistent left superior vena cava' },

  // Fetal / Maternal screening & fetal cardiac findings (O35, Z36)
  { code: 'Z36.89', description: 'Encounter for other specified antenatal screening (Fetal echocardiography)', keywords: 'fetal echo normal antenatal screening' },
  { code: 'O35.8XX0', description: 'Maternal care for other fetal abnormality and damage', keywords: 'fetal abnormality maternal care' },
  { code: 'P29.11', description: 'Neonatal tachycardia', keywords: 'fetal neonatal tachycardia svt' },
  { code: 'P29.12', description: 'Neonatal bradycardia', keywords: 'fetal neonatal bradycardia' },

  // Acquired / Adult Cardiac & Valvular Conditions (I05 - I51, Z01)
  { code: 'I05.0', description: 'Rheumatic mitral stenosis', keywords: 'mitral stenosis rheumatic' },
  { code: 'I08.0', description: 'Disorders of both mitral and aortic valves', keywords: 'mitral aortic valve' },
  { code: 'I11.9', description: 'Hypertensive heart disease without heart failure', keywords: 'hypertensive heart lvh' },
  { code: 'I25.10', description: 'Atherosclerotic heart disease of native coronary artery (CAD)', keywords: 'cad coronary artery ischemic rwma' },
  { code: 'I27.0', description: 'Primary pulmonary hypertension', keywords: 'pulmonary hypertension pah rvsp' },
  { code: 'I27.20', description: 'Pulmonary hypertension, unspecified', keywords: 'pulmonary hypertension rvsp' },
  { code: 'I31.3', description: 'Pericardial effusion (noninflammatory)', keywords: 'pericardial effusion tamponade' },
  { code: 'I34.0', description: 'Nonrheumatic mitral (valve) insufficiency (MR)', keywords: 'mitral regurgitation mr' },
  { code: 'I34.1', description: 'Nonrheumatic mitral (valve) prolapse (MVP)', keywords: 'mitral valve prolapse mvp' },
  { code: 'I35.0', description: 'Nonrheumatic aortic (valve) stenosis (AS)', keywords: 'aortic stenosis as' },
  { code: 'I35.1', description: 'Nonrheumatic aortic (valve) insufficiency (AR)', keywords: 'aortic regurgitation ar' },
  { code: 'I36.1', description: 'Nonrheumatic tricuspid (valve) insufficiency (TR)', keywords: 'tricuspid regurgitation tr' },
  { code: 'I42.0', description: 'Dilated cardiomyopathy (DCM)', keywords: 'dcm dilated cardiomyopathy' },
  { code: 'I42.1', description: 'Obstructive hypertrophic cardiomyopathy (HOCM)', keywords: 'hocm hcm hypertrophic cardiomyopathy' },
  { code: 'I42.2', description: 'Other hypertrophic cardiomyopathy', keywords: 'hcm hypertrophic cardiomyopathy' },
  { code: 'I47.1', description: 'Supraventricular tachycardia (SVT)', keywords: 'svt supraventricular tachycardia arrhythmia' },
  { code: 'I48.91', description: 'Unspecified atrial fibrillation', keywords: 'atrial fibrillation afib arrhythmia' },
  { code: 'I49.9', description: 'Cardiac arrhythmia, unspecified', keywords: 'arrhythmia ectopic pvc pac' },
  { code: 'I50.22', description: 'Chronic systolic (congestive) heart failure (HFrEF)', keywords: 'systolic heart failure hfref reduced ef' },
  { code: 'I50.32', description: 'Chronic diastolic (congestive) heart failure (HFpEF)', keywords: 'diastolic heart failure hfpef dysfunction' },
  { code: 'I50.9', description: 'Heart failure, unspecified', keywords: 'heart failure' },
  { code: 'I51.7', description: 'Cardiomegaly', keywords: 'cardiomegaly enlarged heart' },
  { code: 'Z01.810', description: 'Encounter for preprocedural cardiovascular examination', keywords: 'normal echo preprocedural cardiovascular' },
]

export function searchIcd10Codes(query, limit = 8) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return []
  const scored = []
  for (const item of ICD10_CARDIAC_CODES) {
    const codeLower = item.code.toLowerCase()
    const descLower = item.description.toLowerCase()
    const kwLower = (item.keywords || '').toLowerCase()
    let score = 0
    if (codeLower === q) score = 100
    else if (codeLower.startsWith(q)) score = 80
    else if (descLower.startsWith(q)) score = 70
    else if (descLower.includes(q)) score = 50
    else if (kwLower.includes(q)) score = 40
    else if (codeLower.includes(q)) score = 30
    if (score > 0) {
      scored.push({ ...item, score })
    }
  }
  scored.sort((a, b) => b.score - a.score || a.code.localeCompare(b.code))
  return scored.slice(0, limit)
}

export function normalizeIcdEntries(value) {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item && (item.code || item.description))
      .map((item) => ({
        code: String(item.code || '').trim(),
        description: String(item.description || '').trim(),
      }))
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const match = line.match(/^([A-Z]\d{2}(?:\.[A-Z0-9]+)?)\s*[-–:]\s*(.+)$/i)
        if (match) {
          return { code: match[1].toUpperCase(), description: match[2].trim() }
        }
        return { code: '', description: line }
      })
  }
  return []
}

export function formatIcdEntriesText(entries) {
  return normalizeIcdEntries(entries)
    .map((item) => (item.code ? `${item.code} - ${item.description}` : item.description))
    .filter(Boolean)
    .join('\n')
}
