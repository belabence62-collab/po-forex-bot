-- Ruhatervező: a saját ruhák felpróbálása és a viselt ruha fájlnevének kiírása.
-- Keretrendszertől független (ESX, QBCore, Qbox vagy önálló szerver).
--   /ruhak       a csomag ruháinak listája
--   /ruha 1      az 1. ruha felvétele (csak próba, a karakteredhez nem menti el)
--   /ruhainfo    kiírja, melyik .ytd fájlhoz tartozik, ami most rajtad van

local PARANCSOK = true -- éles szerveren állítsd false-ra, ha a játékosok ne használhassák

local KOMPONENS = {
    [1] = 'berd', [3] = 'uppr', [4] = 'lowr', [5] = 'hand', [6] = 'feet', [7] = 'teef',
    [8] = 'accs', [9] = 'task', [10] = 'decl', [11] = 'jbib'
}
local KIEGESZITO = { [0] = 'p_head', [1] = 'p_eyes', [2] = 'p_ears', [6] = 'p_lwrist', [7] = 'p_rwrist' }
local NEM = { [`mp_m_freemode_01`] = 'm', [`mp_f_freemode_01`] = 'f' }

local function uzenet(szoveg)
    print(szoveg)
    TriggerEvent('chat:addMessage', { color = { 255, 90, 54 }, args = { 'Ruhatervező', szoveg } })
end

local function fajlnev(nem, kulcs, gyujtemeny, szam, textura)
    local kieg = kulcs:sub(1, 2) == 'p_'
    gyujtemeny = (gyujtemeny or ''):lower()
    return ('mp_%s_freemode_01%s%s^%s_diff_%03d_%s%s.ytd'):format(
        nem, kieg and '_p' or '', gyujtemeny ~= '' and ('_' .. gyujtemeny) or '',
        kulcs, szam, string.char(97 + textura), kieg and '' or '_uni')
end

local function felvesz(ruha)
    local ped = PlayerPedId()
    if NEM[GetEntityModel(ped)] ~= ruha.nem then
        return uzenet(('"%s" %s karakterre készült.'):format(ruha.nev, ruha.nem == 'm' and 'férfi' or 'női'))
    end
    if ruha.kieg then
        if ruha.textura >= GetNumberOfPedCollectionPropTextureVariations(ped, ruha.hely, ruha.gyujtemeny, ruha.szam) then
            return uzenet('Ilyen sorszámú kiegészítő nincs a játékban: ' .. ruha.nev)
        end
        SetPedCollectionPropIndex(ped, ruha.hely, ruha.gyujtemeny, ruha.szam, ruha.textura, true)
    else
        if not IsPedCollectionComponentVariationValid(ped, ruha.hely, ruha.gyujtemeny, ruha.szam, ruha.textura) then
            return uzenet('Ilyen sorszámú ruha vagy színváltozat nincs a játékban: ' .. ruha.nev)
        end
        SetPedCollectionComponentVariation(ped, ruha.hely, ruha.gyujtemeny, ruha.szam, ruha.textura, 0)
    end
    uzenet('Rajtad van: ' .. ruha.nev)
end

if PARANCSOK then
    RegisterCommand('ruhak', function()
        if #RUHAK == 0 then return uzenet('Ebben a csomagban nincs ruha.') end
        for i, ruha in ipairs(RUHAK) do
            uzenet(('%d. %s (%s)'):format(i, ruha.nev, ruha.nem == 'm' and 'férfi' or 'női'))
        end
    end, false)

    RegisterCommand('ruha', function(_, args)
        local ruha = RUHAK[tonumber(args[1] or '') or 0]
        if not ruha then return uzenet('Használat: /ruha sorszám (lista: /ruhak)') end
        felvesz(ruha)
    end, false)

    RegisterCommand('ruhainfo', function()
        local ped = PlayerPedId()
        local nem = NEM[GetEntityModel(ped)]
        if not nem then return uzenet('Ez csak az online férfi és női karakterrel működik.') end
        for hely, kulcs in pairs(KOMPONENS) do
            local szam = GetPedDrawableVariation(ped, hely)
            local gy = GetPedCollectionNameFromDrawable(ped, hely, szam)
            local helyi = GetPedCollectionLocalIndexFromDrawable(ped, hely, szam)
            if gy and helyi >= 0 then uzenet(fajlnev(nem, kulcs, gy, helyi, GetPedTextureVariation(ped, hely))) end
        end
        for hely, kulcs in pairs(KIEGESZITO) do
            local szam = GetPedPropIndex(ped, hely)
            if szam >= 0 then
                local gy = GetPedCollectionNameFromProp(ped, hely, szam)
                local helyi = GetPedCollectionLocalIndexFromProp(ped, hely, szam)
                if gy and helyi >= 0 then uzenet(fajlnev(nem, kulcs, gy, helyi, GetPedPropTextureIndex(ped, hely))) end
            end
        end
        uzenet('Ha _uni végű fájlt nem találsz, keresd ugyanezt _whi végűként.')
    end, false)
end
