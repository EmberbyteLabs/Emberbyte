import Foundation
import CoreBluetooth

// One foreground discovery window. All delegates and WebKit calls run on main.
// Never put a device name, identifier, public key or record in advertisements.
final class Radio: NSObject, CBCentralManagerDelegate, CBPeripheralManagerDelegate, CBPeripheralDelegate {
    private let service = CBUUID(string: "6B1A2F50-9C2D-4D97-8F52-39CE6C00B750")
    private let input = CBUUID(string: "6B1A2F51-9C2D-4D97-8F52-39CE6C00B750")
    private let output = CBUUID(string: "6B1A2F52-9C2D-4D97-8F52-39CE6C00B750")
    private var central: CBCentralManager?
    private var peripheral: CBPeripheralManager?
    private var remote: CBPeripheral?
    private var subscriber: CBCentral?
    private var tx: CBCharacteristic?
    private var notifier: CBMutableCharacteristic?
    private var queued: Data?
    private var running = true
    private var ready = false
    private var writing = false
    private var started = false
    let token: String
    private let emit: (String, String) -> Void

    init(token: String, emit: @escaping (String, String) -> Void) {
        self.token = token
        self.emit = emit
    }

    func start(scan: Bool) {
        guard running, !started else { return }
        if scan {
            central = CBCentralManager(delegate: self, queue: nil, options: [CBCentralManagerOptionShowPowerAlertKey: false])
        } else {
            peripheral = CBPeripheralManager(delegate: self, queue: nil, options: [CBPeripheralManagerOptionShowPowerAlertKey: false])
        }
    }

    func stop() {
        guard running else { return }
        running = false
        ready = false
        central?.delegate = nil
        remote?.delegate = nil
        peripheral?.delegate = nil
        if central?.state == .poweredOn {
            central?.stopScan()
            if let remote { central?.cancelPeripheralConnection(remote) }
        }
        if peripheral?.state == .poweredOn {
            peripheral?.stopAdvertising()
            peripheral?.removeAllServices()
        }
        subscriber = nil
        remote = nil
        queued = nil
        central = nil
        peripheral = nil
    }

    private func finish(_ reason: String = "closed") {
        guard running else { return }
        stop()
        emit(reason, "")
    }

    private func powered(_ state: CBManagerState) -> Bool {
        guard running else { return false }
        switch state {
        case .poweredOn: return true
        case .unknown, .resetting: return false
        case .unauthorized: finish("denied")
        default: finish("unavailable")
        }
        return false
    }

    private func open(_ capacity: Int) {
        guard running, !ready, capacity >= 20 else { return finish() }
        ready = true
        emit("open", String(min(180,capacity)))
    }

    private func packet(_ data: Data) {
        guard running, ready, (2...180).contains(data.count) else { return finish() }
        emit("packet", data.base64EncodedString())
    }

    func write(_ data: Data) {
        guard running, ready, !writing, (2...180).contains(data.count) else { return finish() }
        writing = true
        if let remote, let tx, data.count <= remote.maximumWriteValueLength(for: .withResponse) {
            remote.writeValue(data, for: tx, type: .withResponse)
        } else if let subscriber, data.count <= subscriber.maximumUpdateValueLength {
            queued = data
            flush()
        } else { finish() }
    }

    private func flush() {
        guard running, let peripheral, let notifier, let subscriber, let bytes = queued else { return }
        if peripheral.updateValue(bytes, for: notifier, onSubscribedCentrals: [subscriber]) {
            queued = nil
            writing = false
            emit("sent","")
        }
    }

    func centralManagerDidUpdateState(_ manager: CBCentralManager) {
        guard powered(manager.state), !started else { return }
        started = true
        manager.scanForPeripherals(withServices: [service], options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
        emit("searching","")
    }

    func centralManager(_ manager: CBCentralManager, didDiscover peer: CBPeripheral,
                        advertisementData: [String:Any], rssi RSSI: NSNumber) {
        guard running, remote == nil else { return }
        remote = peer
        peer.delegate = self
        manager.stopScan()
        emit("found","")
        manager.connect(peer)
    }

    func centralManager(_ manager: CBCentralManager, didConnect peer: CBPeripheral) {
        if running, peer === remote { peer.discoverServices([service]) }
    }
    func centralManager(_ manager: CBCentralManager, didFailToConnect peer: CBPeripheral, error: Error?) { finish() }
    func centralManager(_ manager: CBCentralManager, didDisconnectPeripheral peer: CBPeripheral, error: Error?) { finish() }

    func peripheral(_ peer: CBPeripheral, didDiscoverServices error: Error?) {
        guard running, error == nil, let found = peer.services?.first(where: { $0.uuid == service }) else { return finish() }
        peer.discoverCharacteristics([input,output], for: found)
    }

    func peripheral(_ peer: CBPeripheral, didDiscoverCharacteristicsFor found: CBService, error: Error?) {
        guard running, error == nil, found.uuid == service,
              let incoming = found.characteristics?.first(where: { $0.uuid == output && $0.properties.contains(.notify) }),
              let outgoing = found.characteristics?.first(where: { $0.uuid == input && $0.properties.contains(.write) }) else { return finish() }
        tx = outgoing
        peer.setNotifyValue(true, for: incoming)
    }

    func peripheral(_ peer: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        guard error == nil, characteristic.uuid == output, characteristic.isNotifying else { return finish() }
        // With-response limits can include long writes. Each frame must fit
        // a single ATT request, even when a peer negotiated the minimum MTU.
        open(min(peer.maximumWriteValueLength(for: .withResponse),
                 peer.maximumWriteValueLength(for: .withoutResponse)))
    }

    func peripheral(_ peer: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard error == nil, characteristic.uuid == output, let bytes = characteristic.value else { return finish() }
        packet(bytes)
    }

    func peripheral(_ peer: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
        guard running, writing, error == nil, characteristic.uuid == input else { return finish() }
        writing = false
        emit("sent","")
    }

    func peripheralManagerDidUpdateState(_ manager: CBPeripheralManager) {
        guard powered(manager.state), !started else { return }
        started = true
        let primary = CBMutableService(type: service, primary: true)
        let notify = CBMutableCharacteristic(type: output, properties: .notify, value: nil, permissions: [])
        notifier = notify
        primary.characteristics = [
            CBMutableCharacteristic(type: input, properties: .write, value: nil, permissions: .writeable), notify
        ]
        manager.add(primary)
    }

    func peripheralManager(_ manager: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        guard running, error == nil else { return finish("no-advertising") }
        manager.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [self.service]])
    }

    func peripheralManagerDidStartAdvertising(_ manager: CBPeripheralManager, error: Error?) {
        guard running, error == nil else { return finish("no-advertising") }
        emit("searching","")
    }

    func peripheralManager(_ manager: CBPeripheralManager, central: CBCentral, didSubscribeTo characteristic: CBCharacteristic) {
        guard running, subscriber == nil, characteristic.uuid == output else { return }
        subscriber = central
        manager.stopAdvertising()
        emit("found","")
    }

    func peripheralManager(_ manager: CBPeripheralManager, central: CBCentral, didUnsubscribeFrom characteristic: CBCharacteristic) {
        if subscriber?.identifier == central.identifier { finish() }
    }

    func peripheralManager(_ manager: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
        guard let request = requests.first else { return }
        guard running, requests.count == 1, request.offset == 0, request.characteristic.uuid == input,
              subscriber?.identifier == request.central.identifier,
              let bytes = request.value, (2...180).contains(bytes.count) else {
            return manager.respond(to: request, withResult: .writeNotPermitted)
        }
        manager.respond(to: request, withResult: .success)
        if !ready { open(request.central.maximumUpdateValueLength) }
        packet(bytes)
    }

    func peripheralManagerIsReady(toUpdateSubscribers manager: CBPeripheralManager) { flush() }
}
