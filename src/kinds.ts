import type { Kind } from '../shared'

export const KINDS: Record<Kind, { one: string; many: string; example: string; fields: string[]; docs: string[] }> = {
  pessoa: {
    one: 'Pessoa', many: 'Pessoas', example: 'Nome da pessoa',
    fields: ['CPF', 'RG', 'Data de nascimento', 'CNH', 'Passaporte', 'Título de eleitor', 'PIS', 'Cartão SUS'],
    docs: ['RG', 'CPF', 'CNH', 'Passaporte', 'Certidão de nascimento', 'Certidão de casamento', 'Título de eleitor', 'Comprovante de residência', 'Carteira de vacinação', 'Carteirinha do plano de saúde'],
  },
  imovel: {
    one: 'Imóvel', many: 'Imóveis', example: 'Ex.: Apartamento da praia',
    fields: ['Endereço', 'CEP', 'Matrícula', 'Inscrição do IPTU', 'Instalação de luz', 'Matrícula de água'],
    docs: ['Escritura', 'Matrícula', 'IPTU', 'Contrato de aluguel', 'Contrato de compra e venda', 'Seguro residencial', 'Conta de luz', 'Conta de água', 'Planta'],
  },
  veiculo: {
    one: 'Veículo', many: 'Veículos', example: 'Ex.: Onix prata',
    fields: ['Placa', 'Renavam', 'Chassi', 'Modelo e ano', 'Apólice do seguro'],
    docs: ['CRLV', 'CRV / ATPV-e', 'IPVA', 'Apólice do seguro', 'Nota fiscal', 'Manual e garantia'],
  },
  outro: {
    one: 'Outro', many: 'Outros', example: 'Ex.: Empresa, pet, viagem',
    fields: ['Número', 'CNPJ'],
    docs: ['Contrato', 'Nota fiscal', 'Certificado', 'Recibo', 'Garantia'],
  },
}
export const KIND_ORDER = Object.keys(KINDS) as Kind[]
