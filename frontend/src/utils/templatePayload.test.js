import { buildTemplatePayload } from './templatePayload';

const names = (data) => Object.keys(buildTemplatePayload(data, 'x', '', '').role_specific_data);

test('field names follow the report template', () => {
  expect(names({ purposeOfEva: '', coordEasting: '', summaryOfSciencedome: '', greenhabWaterUseGallons: '' }))
    .toEqual(['purpose', 'coord_easting', 'summary_of_sciencedome', 'greenhab_water_use_gallons']);
});

test('the safety checklist headings become plain names', () => {
  const equipment = { 'CO alarm': { 'HAB Upper': true, RAM: true, GreenHab: false }, 'Radios (Ch 10 & 22)': { SciDome: true } };
  expect(buildTemplatePayload({ equipment }, 'hso_checklist', '', '').role_specific_data.equipment)
    .toEqual({ co_alarm: { hab_upper: true, ram: true, greenhab: false }, radios: { sciencedome: true } });
});
